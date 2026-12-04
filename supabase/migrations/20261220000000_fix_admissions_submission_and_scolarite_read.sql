-- UNIVIA — Corrective migration: server-imposed submission instant + Scolarité read.
--
-- Two defects remain on the state machine after
-- `20261218000000_fix_admissions_workflow_coherence.sql`. Both are proved by
-- `supabase/tests/fixtures/admissions_lifecycle_assertions.sql`, which replays
-- the whole candidate -> director decision -> registrar conversion cycle.
--
-- 1. The submission instant is client-controlled.
--    The candidate guard was narrowed so that `submitted_at` may be written
--    "only once, and only while moving to submitted" — but it accepts whatever
--    value the client sends. A candidate (or any caller able to write the row)
--    can therefore backdate the submission of a candidature to an arbitrary
--    date, including before the admission programme opened. The submission
--    instant is institutional metadata and must be stamped by the server.
--
-- 2. A registrar cannot read the candidature it must take over.
--    Every read policy on `applications`, `application_documents` and
--    `application_events` is gated on `admissions_read`, a capability the
--    registrar does not hold. `POST .../applications/[id]/convert` runs its
--    pre-check with the user's JWT, so it reads zero rows and answers
--    `candidature_introuvable` (404) before the RPC is ever called: the
--    Scolarité conversion path is unreachable (issue #319).
--
-- Additive migration: it never edits an already-applied file.

begin;

-- ---------------------------------------------------------------------------
-- 1. The server stamps the submission instant
-- ---------------------------------------------------------------------------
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
  -- The submission instant is institutional metadata. It may only change as a
  -- side effect of an allowed transition into `submitted`, and the server
  -- imposes its own value so a client can neither backdate nor omit it.
  if new.status = 'submitted' and old.status in ('draft', 'additional_docs_requested') then
    new.submitted_at := now();
  elsif new.submitted_at is distinct from old.submitted_at then
    raise exception 'the submission instant is imposed by the server' using errcode = '42501';
  end if;

  -- Candidate restrictions apply to every UPDATE, including a withdrawal
  -- performed in the same statement as an attempted metadata mutation.
  if v_actor is not null and old.candidate_id = v_actor
     and (new.admin_notes is distinct from old.admin_notes
       or new.documents is distinct from old.documents
       or new.created_at is distinct from old.created_at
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

revoke all on function private.enforce_application_status_transition() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The stale staff guard no longer blocks the Scolarité conversion
-- ---------------------------------------------------------------------------
-- `20261203120000_admissions_role_separation.sql` left
-- `enforce_admission_application_staff_update` on `public.applications` with the
-- role list (`director/admin/admissions`) and the transition map (no
-- `converted`) that predate `20261211000000`. Both BEFORE-UPDATE triggers fire,
-- so the controlled transfer `accepted -> converted` was refused for every
-- actor: a registrar was refused by the stale role list, a director by the
-- stale transition map. The authoritative state machine is the
-- newer one; this guard is rewritten to cover only what it does not already
-- cover.
create or replace function private.enforce_admission_application_staff_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_role text := (select private.current_school_role());
begin
  -- Actors without a school membership, and the candidate acting on their own
  -- file, are governed by private.enforce_application_status_transition().
  if actor_role is null or old.candidate_id = (select auth.uid()) then
    return new;
  end if;

  -- The content of a candidature and its submission/creation instants belong to
  -- the candidate. Admissions staff instruct and decide, they never rewrite the
  -- submitted data.
  if new.form_data is distinct from old.form_data
     or new.documents is distinct from old.documents
     or new.created_at is distinct from old.created_at
     or new.submitted_at is distinct from old.submitted_at then
    raise exception 'candidature content is candidate-owned' using errcode = '42501';
  end if;

  -- Review bookkeeping is only written by the audited instruction transition.
  if new.reviewed_at is distinct from old.reviewed_at
     or new.reviewed_by is distinct from old.reviewed_by then
    if old.status is not distinct from new.status
       or new.status not in ('under_review', 'additional_docs_requested')
       or new.reviewed_by is distinct from (select auth.uid()) then
      raise exception using errcode = '42501', message = 'acteur_instruction_invalide';
    end if;
  end if;

  -- Decision bookkeeping is only written by the director's audited decision.
  if new.decided_at is distinct from old.decided_at
     or new.decided_by is distinct from old.decided_by then
    if actor_role <> 'director'
       or new.status not in ('accepted', 'rejected')
       or new.decided_by is distinct from (select auth.uid())
       or new.decided_at is null then
      raise exception using errcode = '42501', message = 'decision_direction_requise';
    end if;
  end if;

  -- The controlled transfer accepted -> converted belongs to Scolarité.
  if new.status is distinct from old.status
     and new.status = 'converted'
     and actor_role not in ('director', 'admin', 'registrar') then
    raise exception using errcode = '42501', message = 'permission_scolarite_requise';
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_admission_application_staff_update() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Scolarité must be able to read the file it takes over (#319)
-- ---------------------------------------------------------------------------
-- The grant is deliberately narrow: Scolarité only ever needs the files of the
-- candidates it is taking over. It grants no write, so a registrar still cannot
-- modify a decision or a candidature dossier.

drop policy if exists "scolarite read accepted applications" on public.applications;
create policy "scolarite read accepted applications" on public.applications
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (
      school_id = (select private.current_school_id())
      and status in ('accepted', 'converted')
      and (select private.has_school_capability('academic_read'))
    )
  );

drop policy if exists "scolarite read accepted application documents" on public.application_documents;
create policy "scolarite read accepted application documents" on public.application_documents
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications
        where school_id = (select private.current_school_id())
          and status in ('accepted', 'converted')
      )
      and (select private.has_school_capability('academic_read'))
    )
  );

drop policy if exists "scolarite read accepted application events" on public.application_events;
create policy "scolarite read accepted application events" on public.application_events
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications
        where school_id = (select private.current_school_id())
          and status in ('accepted', 'converted')
      )
      and (select private.has_school_capability('academic_read'))
    )
  );

commit;