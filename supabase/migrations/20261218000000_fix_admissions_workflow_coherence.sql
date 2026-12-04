-- UNIVIA — Admissions workflow coherence corrections.
--
-- Two functional defects found while reviewing the admissions module:
--
-- 1. `transition_application` accepted the `admin` role for an official
--    decision, while the capability matrix (`private.has_school_capability`)
--    grants `admissions_decide` to the director only and the status transition
--    trigger already raises "only the director may decide an application".
--    The RPC is now the single source of truth and matches that matrix.
--
-- 2. Candidate submission could not work: the route set `submitted_at` from
--    the client while `enforce_application_status_transition` forbids a
--    candidate from changing any institutional field. The submission now goes
--    through a dedicated transactional RPC that keeps the timestamp
--    server-assigned, re-checks the admission window and the duplicate guard.
--
-- Additive: it only redefines two functions and adds one. No existing column,
-- policy or row is altered. Production application still requires the explicit
-- approval, verified backup and human review described in AGENTS.md.

begin;

-- ---------------------------------------------------------------------------
-- 1. Official decision is reserved to the institutional authority
-- ---------------------------------------------------------------------------
create or replace function public.transition_application(
  p_application_id uuid,
  p_target_status text,
  p_reason text,
  p_correlation_id uuid,
  p_document_ids uuid[] default '{}'::uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications%rowtype;
  v_program public.admission_programs%rowtype;
  v_school_id uuid;
  v_role text;
  v_platform_admin boolean;
  v_required jsonb;
  v_doc jsonb;
  v_code text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_target_status not in (
    'under_review', 'additional_docs_requested', 'accepted', 'rejected', 'withdrawn'
  ) then
    raise exception 'unsupported target status' using errcode = '22023';
  end if;

  select * into v_application
  from public.applications
  where id = p_application_id
  for update;
  if not found then
    raise exception 'application not found' using errcode = 'P0002';
  end if;

  v_platform_admin := (select private.is_platform_admin());
  v_school_id := v_application.school_id;
  if not v_platform_admin
     and v_school_id is distinct from (select private.current_school_id()) then
    raise exception 'application outside current school' using errcode = '42501';
  end if;

  v_role := coalesce(
    (select private.current_school_role()),
    case when v_platform_admin then 'director' else 'unknown' end
  );

  if p_target_status in ('accepted', 'rejected') then
    -- The decision capability belongs to the director alone: `admin`,
    -- `admissions` and `registrar` instruct the file, they never decide it.
    if not v_platform_admin and v_role <> 'director' then
      raise exception 'only the institutional authority may decide' using errcode = '42501';
    end if;
    if v_reason is null or length(v_reason) < 5 then
      raise exception 'decision reason required' using errcode = '22023';
    end if;
  elsif not v_platform_admin and v_role not in ('director', 'admin', 'admissions') then
    raise exception 'admissions permission required' using errcode = '42501';
  end if;

  select * into v_program
  from public.admission_programs
  where id = v_application.admission_program_id;

  if p_target_status in ('accepted', 'rejected') then
    v_required := coalesce(v_program.required_documents, '[]'::jsonb);
    if jsonb_typeof(v_required) = 'array' then
      for v_doc in select value from jsonb_array_elements(v_required) loop
        if jsonb_typeof(v_doc) = 'string' then
          v_code := v_doc #>> '{}';
        else
          v_code := coalesce(v_doc ->> 'code', v_doc ->> 'type', v_doc ->> 'id');
        end if;
        if v_code is null then continue; end if;
        if not exists (
          select 1 from public.application_documents d
          where d.application_id = v_application.id
            and d.document_type = v_code
            and d.verification_status = 'verified'
        ) then
          raise exception 'required document not verified: %', v_code using errcode = '22023';
        end if;
      end loop;
    end if;
  end if;

  perform set_config('univia.admission_reason', coalesce(v_reason, ''), true);
  perform set_config('univia.correlation_id', coalesce(p_correlation_id::text, ''), true);
  perform set_config('univia.document_ids', array_to_string(coalesce(p_document_ids, '{}'), ','), true);

  update public.applications
  set status = p_target_status,
      updated_at = now(),
      reviewed_at = case
        when p_target_status in ('under_review', 'additional_docs_requested') then now()
        else reviewed_at
      end,
      reviewed_by = case
        when p_target_status in ('under_review', 'additional_docs_requested') then auth.uid()
        else reviewed_by
      end,
      decided_at = case
        when p_target_status in ('accepted', 'rejected') then now()
        else decided_at
      end,
      decided_by = case
        when p_target_status in ('accepted', 'rejected') then auth.uid()
        else decided_by
      end,
      decision_reason = case
        when p_target_status in ('accepted', 'rejected') then v_reason
        else decision_reason
      end
  where id = v_application.id
  returning * into v_application;

  return jsonb_build_object(
    'application_id', v_application.id,
    'status', v_application.status,
    'reviewed_at', v_application.reviewed_at,
    'decided_at', v_application.decided_at,
    'decision_reason', v_application.decision_reason
  );
end;
$$;

revoke all on function public.transition_application(uuid, text, text, uuid, uuid[]) from public, anon;
grant execute on function public.transition_application(uuid, text, text, uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Candidate submission: one transactional, server-owned transition
-- ---------------------------------------------------------------------------
create or replace function public.submit_candidate_application(
  p_application_id uuid,
  p_form_data jsonb default null,
  p_correlation_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications%rowtype;
  v_program public.admission_programs%rowtype;
  v_candidate_id uuid;
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select * into v_application
  from public.applications
  where id = p_application_id
  for update;
  if not found then
    raise exception 'application not found' using errcode = 'P0002';
  end if;

  v_candidate_id := v_application.candidate_id;
  if v_candidate_id is distinct from auth.uid() then
    raise exception 'not your application' using errcode = '42501';
  end if;

  if v_application.status <> 'draft' then
    raise exception 'only a draft application can be submitted' using errcode = '22023';
  end if;

  select * into v_program
  from public.admission_programs
  where id = v_application.admission_program_id;
  if v_program.id is null then
    raise exception 'admission program not found' using errcode = 'P0002';
  end if;

  if not coalesce(v_program.is_published, false) then
    raise exception 'admission program is not published' using errcode = '22023';
  end if;
  if v_program.application_opens_at is not null
     and v_program.application_opens_at > now() then
    raise exception 'application window is not open yet' using errcode = '22023';
  end if;
  if v_program.application_closes_at is not null
     and v_program.application_closes_at < now() then
    raise exception 'application window is closed' using errcode = '22023';
  end if;

  -- A candidate may hold only one live application per admission program.
  if exists (
    select 1 from public.applications other
    where other.candidate_id = v_candidate_id
      and other.admission_program_id = v_application.admission_program_id
      and other.id <> v_application.id
      and other.status in ('draft', 'submitted', 'under_review', 'additional_docs_requested')
  ) then
    raise exception 'another application is already in progress' using errcode = '22023';
  end if;

  perform set_config('univia.correlation_id', coalesce(p_correlation_id::text, ''), true);

  update public.applications
  set form_data = coalesce(p_form_data, form_data),
      status = 'submitted',
      submitted_at = now(),
      updated_at = now()
  where id = v_application.id
  returning * into v_application;

  return jsonb_build_object(
    'application_id', v_application.id,
    'reference', v_application.reference,
    'status', v_application.status,
    'submitted_at', v_application.submitted_at
  );
end;
$$;

revoke all on function public.submit_candidate_application(uuid, jsonb, uuid) from public, anon;
grant execute on function public.submit_candidate_application(uuid, jsonb, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. A candidate may stamp their own submission timestamp, once
-- ---------------------------------------------------------------------------
-- The institutional-field guard rejected any `submitted_at` write, including
-- the legitimate draft -> submitted transition performed by the owner. That
-- made submission impossible through the candidate API. The guard is narrowed
-- to its real intent: the candidate may never touch staff or decision fields,
-- and the submission timestamp may only ever be stamped once, and only while
-- moving to `submitted`.
create or replace function private.enforce_application_status_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_actor uuid := auth.uid();
  v_reason text;
  v_allowed boolean := false;
begin
  if v_actor is not null and old.candidate_id = v_actor
     and (new.admin_notes is distinct from old.admin_notes
       or new.documents is distinct from old.documents
       or new.created_at is distinct from old.created_at
       or (
         new.submitted_at is distinct from old.submitted_at
         and (old.submitted_at is not null or new.status <> 'submitted')
       )
       or new.decided_at is distinct from old.decided_at
       or new.decided_by is distinct from old.decided_by
       or new.decision_reason is distinct from old.decision_reason
       or new.reviewed_at is distinct from old.reviewed_at
       or new.reviewed_by is distinct from old.reviewed_by
       or new.converted_student_id is distinct from old.converted_student_id
       or new.converted_at is distinct from old.converted_at) then
    raise exception 'candidates cannot change institutional fields' using errcode = '42501';
  end if;

  if new.status is not distinct from old.status then
    -- Identity fields are immutable for every actor.
    if new.candidate_id is distinct from old.candidate_id
       or new.school_id is distinct from old.school_id
       or new.reference is distinct from old.reference
       or new.admission_program_id is distinct from old.admission_program_id then
      raise exception 'application identity fields are immutable' using errcode = '42501';
    end if;

    return new;
  end if;

  if new.candidate_id is distinct from old.candidate_id
     or new.school_id is distinct from old.school_id
     or new.reference is distinct from old.reference
     or new.admission_program_id is distinct from old.admission_program_id then
    raise exception 'application identity fields are immutable' using errcode = '42501';
  end if;

  -- Trusted server-side jobs (service_role) have no auth.uid().
  if v_actor is null then
    return new;
  end if;

  v_role := coalesce(
    (select private.current_school_role()),
    case when new.candidate_id = v_actor then 'candidate' else 'unknown' end
  );

  if v_role = 'candidate' then
    v_allowed := (old.status, new.status) in (
      ('draft', 'submitted'),
      ('draft', 'withdrawn'),
      ('submitted', 'withdrawn'),
      ('under_review', 'withdrawn'),
      ('additional_docs_requested', 'submitted'),
      ('additional_docs_requested', 'withdrawn')
    );
  elsif v_role in ('director', 'admin', 'admissions') then
    v_allowed := (old.status, new.status) in (
      ('draft', 'submitted'),
      ('draft', 'withdrawn'),
      ('submitted', 'under_review'),
      ('submitted', 'additional_docs_requested'),
      ('submitted', 'withdrawn'),
      ('under_review', 'additional_docs_requested')
    );
  end if;

  if v_role = 'director' then
    v_allowed := v_allowed or (old.status, new.status) in (
      ('under_review', 'accepted'),
      ('under_review', 'rejected'),
      ('additional_docs_requested', 'accepted'),
      ('additional_docs_requested', 'rejected')
    );
  end if;

  if v_role in ('director', 'admin', 'registrar') then
    v_allowed := v_allowed or (old.status, new.status) = ('accepted', 'converted');
  end if;

  if new.status in ('accepted', 'rejected') and v_role <> 'director' then
    raise exception 'only the director may decide an application' using errcode = '42501';
  end if;

  if not v_allowed then
    raise exception 'invalid application transition % -> %', old.status, new.status using errcode = '22023';
  end if;

  if new.status in ('accepted', 'rejected') then
    v_reason := coalesce(nullif(new.decision_reason, ''), nullif(current_setting('univia.admission_reason', true), ''));
    if v_reason is null or length(btrim(v_reason)) < 5 then
      raise exception 'a decision reason is required' using errcode = '22023';
    end if;
  end if;

  return new;
end;
$$;

commit;