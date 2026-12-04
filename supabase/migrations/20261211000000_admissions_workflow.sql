-- UNIVIA — Admissions workflow, audit, notifications and controlled conversion.
-- Additive migration. It never rewrites an already-applied migration.
-- Production application requires the explicit approval, backup and review
-- described in AGENTS.md.

begin;

-- ---------------------------------------------------------------------------
-- 1. Institutional role for admissions officers (never auto-assigned)
-- ---------------------------------------------------------------------------
alter table public.school_memberships
  drop constraint if exists school_memberships_role_check;
alter table public.school_memberships
  add constraint school_memberships_role_check
  check (role in ('director', 'admin', 'accountant', 'registrar', 'admissions', 'teacher'));

-- Capability mapping used by RLS and the workflow RPCs.
create or replace function private.has_school_capability(p_capability text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case (select private.current_school_role())
    when 'director' then p_capability in (
      'school_read', 'academic_read', 'academic_write',
      'admissions_read', 'admissions_write', 'admissions_decide', 'finance_read'
    )
    when 'admin' then p_capability in (
      'school_read', 'academic_read', 'academic_write',
      'admissions_read', 'admissions_write', 'finance_read'
    )
    when 'accountant' then p_capability in (
      'school_read', 'finance_read', 'finance_write', 'student_finance_read'
    )
    when 'registrar' then p_capability in (
      'school_read', 'academic_read', 'academic_write'
    )
    when 'admissions' then p_capability in (
      'school_read', 'admissions_read', 'admissions_write'
    )
    when 'teacher' then p_capability in ('school_read', 'teacher_workspace')
    else false
  end
$$;

revoke all on function private.has_school_capability(text) from public, anon;
grant execute on function private.has_school_capability(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Application status, decision and conversion link
-- ---------------------------------------------------------------------------
alter table public.applications
  drop constraint if exists applications_status_check;
alter table public.applications
  add constraint applications_status_check
  check (status in (
    'draft', 'submitted', 'under_review', 'additional_docs_requested',
    'accepted', 'rejected', 'withdrawn', 'cancelled', 'converted'
  ));

alter table public.applications
  add column if not exists decision_reason text,
  add column if not exists converted_student_id uuid,
  add column if not exists converted_at timestamptz;

alter table public.applications
  drop constraint if exists applications_converted_student_fk;
alter table public.applications
  add constraint applications_converted_student_fk
  foreign key (school_id, converted_student_id)
  references public.students (school_id, id) on delete restrict;

create unique index if not exists applications_converted_student_uidx
  on public.applications (converted_student_id)
  where converted_student_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Immutable, tenant-scoped audit events
-- ---------------------------------------------------------------------------
alter table public.application_events
  add column if not exists school_id uuid references public.schools(id) on delete restrict,
  add column if not exists correlation_id uuid,
  add column if not exists reason text,
  add column if not exists document_ids uuid[] not null default '{}'::uuid[];

update public.application_events e
set school_id = a.school_id
from public.applications a
where e.application_id = a.id and e.school_id is null;

alter table public.application_events
  alter column school_id set not null;

alter table public.application_events
  drop constraint if exists application_events_event_type_check;
alter table public.application_events
  add constraint application_events_event_type_check
  check (event_type in (
    'created', 'draft_saved', 'submitted', 'draft_resumed', 'doc_uploaded',
    'doc_removed', 'doc_verified', 'doc_rejected', 'review_started',
    'additional_docs_requested', 'additional_docs_provided', 'accepted',
    'rejected', 'withdrawn', 'cancelled', 'converted_to_student', 'updated'
  ));

alter table public.application_events
  drop constraint if exists application_events_actor_role_check;
alter table public.application_events
  add constraint application_events_actor_role_check
  check (actor_role in ('candidate', 'admin', 'registrar', 'director', 'admissions', 'dev', 'system'));

create index if not exists application_events_school_created_idx
  on public.application_events (school_id, created_at desc);
create index if not exists application_events_correlation_idx
  on public.application_events (correlation_id)
  where correlation_id is not null;

create or replace function private.reject_application_event_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'application_events are immutable' using errcode = '42501';
end;
$$;

revoke all on function private.reject_application_event_mutation() from public, anon, authenticated;
drop trigger if exists application_events_immutable on public.application_events;
create trigger application_events_immutable
before update or delete on public.application_events
for each row execute function private.reject_application_event_mutation();

-- ---------------------------------------------------------------------------
-- 4. Document verification workflow
-- ---------------------------------------------------------------------------
alter table public.application_documents
  add column if not exists verification_status text not null default 'pending',
  add column if not exists rejection_reason text;

alter table public.application_documents
  drop constraint if exists application_documents_verification_status_check;
alter table public.application_documents
  add constraint application_documents_verification_status_check
  check (verification_status in ('pending', 'verified', 'rejected'));

update public.application_documents
set verification_status = 'verified'
where verified = true and verification_status = 'pending';

create index if not exists application_documents_status_idx
  on public.application_documents (application_id, verification_status);

-- Candidates may not verify their own documents.
create or replace function private.guard_application_document_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate uuid;
begin
  select a.candidate_id into v_candidate
  from public.applications a
  where a.id = new.application_id;

  if auth.uid() is not null and v_candidate = auth.uid() then
    if tg_op = 'INSERT' then
      if new.verification_status <> 'pending'
         or new.verified is distinct from false
         or new.verified_by is not null
         or new.verified_at is not null
         or new.rejection_reason is not null then
        raise exception 'candidate uploads must start pending and unverified' using errcode = '42501';
      end if;
    elsif new.verification_status is distinct from old.verification_status
       or new.verified is distinct from old.verified
       or new.verified_by is distinct from old.verified_by
       or new.verified_at is distinct from old.verified_at
       or new.rejection_reason is distinct from old.rejection_reason then
      raise exception 'candidates cannot verify their own documents' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.guard_application_document_verification() from public, anon, authenticated;
drop trigger if exists application_documents_guard_verification on public.application_documents;
create trigger application_documents_guard_verification
before insert or update on public.application_documents
for each row execute function private.guard_application_document_verification();

-- Record uploads/removals in the immutable application timeline.
create or replace function private.audit_application_document_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application_id uuid;
  v_school_id uuid;
  v_candidate_id uuid;
  v_document_id uuid;
  v_role text;
  v_correlation uuid;
begin
  if tg_op = 'DELETE' then
    v_application_id := old.application_id;
    v_document_id := old.id;
  else
    v_application_id := new.application_id;
    v_document_id := new.id;
  end if;

  select a.school_id, a.candidate_id
  into v_school_id, v_candidate_id
  from public.applications a
  where a.id = v_application_id;
  if v_school_id is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  v_role := coalesce(
    (select private.current_school_role()),
    case when v_candidate_id = auth.uid() then 'candidate' else 'system' end
  );
  v_correlation := nullif(current_setting('univia.correlation_id', true), '')::uuid;

  insert into public.application_events (
    application_id, school_id, event_type, actor_id, actor_role,
    correlation_id, document_ids, description
  ) values (
    v_application_id, v_school_id,
    case when tg_op = 'DELETE' then 'doc_removed' else 'doc_uploaded' end,
    auth.uid(), v_role, v_correlation, array[v_document_id],
    case when tg_op = 'DELETE' then 'Pièce supprimée' else 'Pièce ajoutée' end
  );

  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

revoke all on function private.audit_application_document_change() from public, anon, authenticated;
drop trigger if exists audit_application_documents_changes on public.application_documents;
create trigger audit_application_documents_changes
after insert or delete on public.application_documents
for each row execute function private.audit_application_document_change();

-- ---------------------------------------------------------------------------
-- 5. Idempotent candidate notifications
-- ---------------------------------------------------------------------------
alter table public.candidate_notifications
  add column if not exists dedupe_key text,
  add column if not exists correlation_id uuid;

alter table public.candidate_notifications
  drop constraint if exists candidate_notifications_notification_type_check;
alter table public.candidate_notifications
  add constraint candidate_notifications_notification_type_check
  check (notification_type in (
    'application_received', 'application_submitted', 'application_under_review',
    'additional_docs_requested', 'application_accepted', 'application_rejected',
    'deadline_approaching', 'decision_made', 'converted_to_student',
    'transferred_to_scolarite'
  ));

create unique index if not exists candidate_notifications_dedupe_uidx
  on public.candidate_notifications (dedupe_key)
  where dedupe_key is not null;

create index if not exists candidate_notifications_correlation_idx
  on public.candidate_notifications (correlation_id)
  where correlation_id is not null;

-- ---------------------------------------------------------------------------
-- 6. Rebuild admissions RLS around explicit capabilities
-- ---------------------------------------------------------------------------
drop policy if exists "school staff read applications" on public.applications;
drop policy if exists "school staff manage applications" on public.applications;
drop policy if exists "candidates update own draft applications" on public.applications;
drop policy if exists "candidates read own applications" on public.applications;
drop policy if exists "candidates create own applications" on public.applications;

create policy "candidates read own applications" on public.applications
  for select to authenticated
  using (candidate_id = (select auth.uid()));

create policy "candidates create own applications" on public.applications
  for insert to authenticated
  with check (
    candidate_id = (select auth.uid())
    and status = 'draft'
  );

-- The status transition trigger is the final guard; this policy only scopes
-- rows and keeps candidates away from decision states.
create policy "candidates update own open applications" on public.applications
  for update to authenticated
  using (
    candidate_id = (select auth.uid())
    and status in ('draft', 'submitted', 'under_review', 'additional_docs_requested')
  )
  with check (
    candidate_id = (select auth.uid())
    and status in ('draft', 'submitted', 'under_review', 'additional_docs_requested', 'withdrawn')
  );

create policy "admissions staff read applications" on public.applications
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (
      school_id = (select private.current_school_id())
      and (select private.has_school_capability('admissions_read'))
    )
  );

create policy "admissions staff update applications" on public.applications
  for update to authenticated
  using (
    (select private.is_platform_admin())
    or (
      school_id = (select private.current_school_id())
      and (select private.has_school_capability('admissions_write'))
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      school_id = (select private.current_school_id())
      and (select private.has_school_capability('admissions_write'))
    )
  );

drop policy if exists "candidates manage own application documents" on public.application_documents;
drop policy if exists "school staff read application documents" on public.application_documents;
drop policy if exists "school staff insert application documents" on public.application_documents;
drop policy if exists "school staff update application documents" on public.application_documents;
drop policy if exists "school staff delete application documents" on public.application_documents;

create policy "candidates read own application documents" on public.application_documents
  for select to authenticated
  using (
    application_id in (
      select id from public.applications where candidate_id = (select auth.uid())
    )
  );

create policy "candidates insert own application documents" on public.application_documents
  for insert to authenticated
  with check (
    application_id in (
      select id from public.applications
      where candidate_id = (select auth.uid())
        and status in ('draft', 'submitted', 'additional_docs_requested')
    )
  );

create policy "candidates delete own application documents" on public.application_documents
  for delete to authenticated
  using (
    application_id in (
      select id from public.applications
      where candidate_id = (select auth.uid())
        and status in ('draft', 'submitted', 'additional_docs_requested')
    )
  );

create policy "admissions staff read application documents" on public.application_documents
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.has_school_capability('admissions_read'))
    )
  );

create policy "admissions staff insert application documents" on public.application_documents
  for insert to authenticated
  with check (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.has_school_capability('admissions_write'))
    )
  );

create policy "admissions staff update application documents" on public.application_documents
  for update to authenticated
  using (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.has_school_capability('admissions_write'))
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.has_school_capability('admissions_write'))
    )
  );

create policy "admissions staff delete application documents" on public.application_documents
  for delete to authenticated
  using (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.has_school_capability('admissions_write'))
    )
  );

drop policy if exists "school staff read application events" on public.application_events;
create policy "admissions staff read application events" on public.application_events
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.has_school_capability('admissions_read'))
    )
  );

create policy "candidates read own application events" on public.application_events
  for select to authenticated
  using (
    application_id in (
      select id from public.applications where candidate_id = (select auth.uid())
    )
  );

drop policy if exists "system insert candidate notifications" on public.candidate_notifications;

-- ---------------------------------------------------------------------------
-- 7. Application transition guard (defence in depth)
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
  -- Candidate restrictions apply to every UPDATE, including a withdrawal
  -- performed in the same statement as an attempted metadata mutation.
  if v_actor is not null and old.candidate_id = v_actor
     and (new.admin_notes is distinct from old.admin_notes
       or new.documents is distinct from old.documents
       or new.created_at is distinct from old.created_at
       or new.submitted_at is distinct from old.submitted_at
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
drop trigger if exists applications_enforce_status_transition on public.applications;
create trigger applications_enforce_status_transition
before update on public.applications
for each row execute function private.enforce_application_status_transition();

-- ---------------------------------------------------------------------------
-- 8. Replace the audit trigger: one event per transition + idempotent notice
-- ---------------------------------------------------------------------------
create or replace function private.audit_application_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb;
  new_row jsonb;
  row_id uuid;
  actor_role text;
  actor_id uuid;
  v_event_type text;
  v_reason text;
  v_correlation uuid;
  v_document_ids uuid[];
  v_notification_type text;
  v_title text;
  v_message text;
begin
  if tg_op = 'DELETE' then
    return old;
  end if;

  if tg_op = 'INSERT' then
    new_row := to_jsonb(new) - 'admin_notes';
    row_id := (new_row ->> 'id')::uuid;
    v_event_type := 'created';
  else
    old_row := to_jsonb(old) - 'admin_notes';
    new_row := to_jsonb(new) - 'admin_notes';
    row_id := (new_row ->> 'id')::uuid;
    v_event_type := case
      when old.status = new.status then
        case when old.admin_notes is distinct from new.admin_notes then 'updated' else 'draft_saved' end
      when new.status = 'submitted' and old.status = 'additional_docs_requested' then 'additional_docs_provided'
      when new.status = 'under_review' then 'review_started'
      when new.status = 'additional_docs_requested' then 'additional_docs_requested'
      when new.status = 'accepted' then 'accepted'
      when new.status = 'rejected' then 'rejected'
      when new.status = 'withdrawn' then 'withdrawn'
      when new.status = 'cancelled' then 'cancelled'
      when new.status = 'converted' then 'converted_to_student'
      else 'submitted'
    end;
  end if;

  actor_id := auth.uid();
  actor_role := coalesce(
    (select private.current_school_role()),
    case when new.candidate_id = actor_id then 'candidate' else 'system' end
  );
  v_reason := nullif(current_setting('univia.admission_reason', true), '');
  v_correlation := nullif(current_setting('univia.correlation_id', true), '')::uuid;
  v_document_ids := case
    when nullif(current_setting('univia.document_ids', true), '') is null then '{}'::uuid[]
    else string_to_array(current_setting('univia.document_ids', true), ',')::uuid[]
  end;

  insert into public.application_events (
    application_id, school_id, event_type, actor_id, actor_role,
    old_data, new_data, reason, correlation_id, document_ids,
    description
  ) values (
    row_id, new.school_id, v_event_type, actor_id, actor_role,
    old_row, new_row, v_reason, v_correlation, v_document_ids,
    case
      when v_event_type = 'created' then 'Candidature créée'
      when v_event_type = 'submitted' then 'Dossier soumis'
      when v_event_type = 'additional_docs_provided' then 'Pièces complémentaires fournies'
      when v_event_type = 'review_started' then 'Instruction démarrée'
      when v_event_type = 'additional_docs_requested' then 'Pièces complémentaires demandées'
      when v_event_type = 'accepted' then 'Candidature acceptée'
      when v_event_type = 'rejected' then 'Candidature rejetée'
      when v_event_type = 'withdrawn' then 'Candidature retirée'
      when v_event_type = 'converted_to_student' then 'Candidat converti en étudiant'
      else 'Candidature mise à jour'
    end
  );

  if tg_op = 'UPDATE' and old.status is distinct from new.status then
    case new.status
      when 'submitted' then
        v_notification_type := 'application_submitted';
        v_title := 'Dossier soumis';
        v_message := 'Votre dossier de candidature a bien été soumis.';
      when 'under_review' then
        v_notification_type := 'application_under_review';
        v_title := 'Dossier en instruction';
        v_message := 'Votre dossier est en cours d''instruction par le service des admissions.';
      when 'additional_docs_requested' then
        v_notification_type := 'additional_docs_requested';
        v_title := 'Pièces complémentaires demandées';
        v_message := 'Des pièces complémentaires sont nécessaires. Consultez le motif dans votre espace candidat.';
      when 'accepted' then
        v_notification_type := 'application_accepted';
        v_title := 'Candidature acceptée';
        v_message := 'Votre candidature a été acceptée. La scolarité effectuera le contrôle final.';
      when 'rejected' then
        v_notification_type := 'application_rejected';
        v_title := 'Décision d''admission';
        v_message := 'Votre candidature n''a pas été retenue. Le motif est consultable dans votre espace.';
      when 'converted' then
        v_notification_type := 'converted_to_student';
        v_title := 'Inscription confirmée';
        v_message := 'Votre inscription a été enregistrée et votre matricule permanent est disponible.';
      else
        v_notification_type := null;
    end case;

    if v_notification_type is not null then
      insert into public.candidate_notifications (
        candidate_id, application_id, notification_type, title, message,
        dedupe_key, correlation_id
      ) values (
        new.candidate_id, new.id, v_notification_type, v_title, v_message,
        'application:' || new.id::text || ':status:' || new.status, v_correlation
      )
      on conflict (dedupe_key) do nothing;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.audit_application_change() from public, anon, authenticated;
drop trigger if exists audit_applications_changes on public.applications;
create trigger audit_applications_changes
after insert or update or delete on public.applications
for each row execute function private.audit_application_change();

-- ---------------------------------------------------------------------------
-- 9. Transactional staff transition RPC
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

  v_school_id := v_application.school_id;
  if not (select private.is_platform_admin())
     and v_school_id is distinct from (select private.current_school_id()) then
    raise exception 'application outside current school' using errcode = '42501';
  end if;

  v_role := coalesce(
    (select private.current_school_role()),
    case when (select private.is_platform_admin()) then 'director' else 'unknown' end
  );

  if p_target_status in ('accepted', 'rejected') then
    if v_role not in ('director', 'admin') then
      raise exception 'only the institutional authority may decide' using errcode = '42501';
    end if;
    if v_reason is null or length(v_reason) < 5 then
      raise exception 'decision reason required' using errcode = '22023';
    end if;
  elsif v_role not in ('director', 'admin', 'admissions') then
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
-- 10. Document verification RPC
-- ---------------------------------------------------------------------------
create or replace function public.verify_application_document(
  p_document_id uuid,
  p_status text,
  p_reason text,
  p_correlation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_document public.application_documents%rowtype;
  v_application public.applications%rowtype;
  v_role text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'verified', 'rejected') then
    raise exception 'invalid verification status' using errcode = '22023';
  end if;
  if p_status = 'rejected' and (v_reason is null or length(v_reason) < 5) then
    raise exception 'rejection reason required' using errcode = '22023';
  end if;

  select * into v_document
  from public.application_documents
  where id = p_document_id
  for update;
  if not found then
    raise exception 'document not found' using errcode = 'P0002';
  end if;

  select * into v_application
  from public.applications
  where id = v_document.application_id;
  if not found then
    raise exception 'application not found' using errcode = 'P0002';
  end if;

  if not (select private.is_platform_admin())
     and v_application.school_id is distinct from (select private.current_school_id()) then
    raise exception 'document outside current school' using errcode = '42501';
  end if;
  v_role := coalesce(
    (select private.current_school_role()),
    case when (select private.is_platform_admin()) then 'director' else 'unknown' end
  );
  if v_role not in ('director', 'admin', 'admissions') then
    raise exception 'admissions permission required' using errcode = '42501';
  end if;

  update public.application_documents
  set verification_status = p_status,
      verified = (p_status = 'verified'),
      verified_by = case when p_status = 'verified' then auth.uid() else null end,
      verified_at = case when p_status = 'verified' then now() else null end,
      rejection_reason = case when p_status = 'rejected' then v_reason else null end
  where id = p_document_id
  returning * into v_document;

  insert into public.application_events (
    application_id, school_id, event_type, actor_id, actor_role,
    reason, correlation_id, document_ids, description
  ) values (
    v_application.id, v_application.school_id,
    case when p_status = 'rejected' then 'doc_rejected' else 'doc_verified' end,
    auth.uid(), v_role, v_reason, p_correlation_id, array[v_document.id],
    case when p_status = 'rejected' then 'Pièce rejetée' else 'Pièce vérifiée' end
  );

  if p_status = 'rejected' then
    insert into public.candidate_notifications (
      candidate_id, application_id, notification_type, title, message,
      dedupe_key, correlation_id
    ) values (
      v_application.candidate_id, v_application.id, 'additional_docs_requested',
      'Pièce rejetée',
      'Une pièce justificative a été rejetée. Consultez le motif et remplacez-la.',
      'document:' || p_document_id::text || ':rejected', p_correlation_id
    )
    on conflict (dedupe_key) do nothing;
  end if;

  return jsonb_build_object(
    'document_id', v_document.id,
    'verification_status', v_document.verification_status,
    'rejection_reason', v_document.rejection_reason
  );
end;
$$;

revoke all on function public.verify_application_document(uuid, text, text, uuid) from public, anon;
grant execute on function public.verify_application_document(uuid, text, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 11. Transactional, idempotent candidate -> student conversion
-- ---------------------------------------------------------------------------
create or replace function public.convert_application_to_student(
  p_application_id uuid,
  p_classe_id uuid,
  p_curriculum_version_id uuid,
  p_correlation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications%rowtype;
  v_program public.admission_programs%rowtype;
  v_candidate public.candidates%rowtype;
  v_school public.schools%rowtype;
  v_class public.classes%rowtype;
  v_role text;
  v_student_id uuid;
  v_matricule text;
  v_enrollment_id uuid;
  v_enrollment_number text;
  v_names text[];
  v_required jsonb;
  v_doc jsonb;
  v_code text;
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

  v_role := coalesce(
    (select private.current_school_role()),
    case when (select private.is_platform_admin()) then 'director' else 'unknown' end
  );
  if v_role not in ('director', 'admin', 'registrar') then
    raise exception 'scolarity permission required' using errcode = '42501';
  end if;
  if not (select private.is_platform_admin())
     and v_application.school_id is distinct from (select private.current_school_id()) then
    raise exception 'application outside current school' using errcode = '42501';
  end if;

  -- Idempotence: concurrent/repeated calls return the existing conversion.
  if v_application.converted_student_id is not null then
    select s.matricule into v_matricule from public.students s where s.id = v_application.converted_student_id;
    select e.id into v_enrollment_id
    from public.administrative_enrollments e
    where e.student_id = v_application.converted_student_id and e.school_id = v_application.school_id
    order by e.enrolled_at asc limit 1;
    return jsonb_build_object(
      'application_id', v_application.id,
      'student_id', v_application.converted_student_id,
      'matricule', v_matricule,
      'administrative_enrollment_id', v_enrollment_id,
      'idempotent', true
    );
  end if;

  if v_application.status <> 'accepted' then
    raise exception 'only an accepted application can be converted' using errcode = '22023';
  end if;
  if v_application.decided_by is null or v_application.decided_at is null then
    raise exception 'official decision required before conversion' using errcode = '22023';
  end if;

  select * into v_program from public.admission_programs where id = v_application.admission_program_id;
  select * into v_candidate from public.candidates where id = v_application.candidate_id;
  select * into v_school from public.schools where id = v_application.school_id;
  if v_program.id is null or v_candidate.id is null or v_school.id is null then
    raise exception 'conversion source not found' using errcode = 'P0002';
  end if;

  select * into v_class from public.classes
  where id = p_classe_id and school_id = v_application.school_id;
  if v_class.id is null then
    raise exception 'class outside school' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.curriculum_versions cv
    where cv.id = p_curriculum_version_id
      and cv.school_id = v_application.school_id
      and cv.program_id = v_program.program_id
      and cv.academic_year_id = v_program.academic_year_id
  ) then
    raise exception 'curriculum does not match application program/year' using errcode = '22023';
  end if;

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

  v_names := regexp_match(v_candidate.full_name, '^(.*\S)\s+(\S+)$');

  insert into public.students (
    school_id, nom, prenom, classe_id, email, telephone, is_demo
  ) values (
    v_application.school_id,
    case when v_names is null then v_candidate.full_name else v_names[2] end,
    case when v_names is null then null else v_names[1] end,
    p_classe_id,
    v_candidate.email,
    v_candidate.phone,
    coalesce(v_school.is_demo, false)
  )
  returning id, matricule into v_student_id, v_matricule;

  v_enrollment_number := 'ADM-' ||
    regexp_replace(coalesce(v_program.academic_year_id::text, 'ANNEE'), '[^0-9A-Za-z]', '', 'g') || '-' ||
    regexp_replace(v_application.reference, '[^0-9A-Za-z-]', '', 'g');

  insert into public.administrative_enrollments (
    school_id, student_id, program_id, academic_year_id,
    curriculum_version_id, enrollment_number, status, validated_at, validated_by
  ) values (
    v_application.school_id, v_student_id, v_program.program_id, v_program.academic_year_id,
    p_curriculum_version_id, v_enrollment_number, 'active', now(), auth.uid()
  )
  returning id into v_enrollment_id;

  perform set_config('univia.admission_reason', 'Conversion validée par la scolarité', true);
  perform set_config('univia.correlation_id', coalesce(p_correlation_id::text, ''), true);
  perform set_config('univia.document_ids', '', true);

  update public.applications
  set status = 'converted',
      converted_student_id = v_student_id,
      converted_at = now(),
      updated_at = now()
  where id = v_application.id;

  return jsonb_build_object(
    'application_id', v_application.id,
    'student_id', v_student_id,
    'matricule', v_matricule,
    'administrative_enrollment_id', v_enrollment_id,
    'enrollment_number', v_enrollment_number,
    'idempotent', false
  );
end;
$$;

revoke all on function public.convert_application_to_student(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.convert_application_to_student(uuid, uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 12. Storage: private candidate documents, tenant-aware staff access
-- ---------------------------------------------------------------------------
drop policy if exists "candidates upload own admission documents" on storage.objects;
create policy "candidates upload own admission documents" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'admission-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "candidates read own admission documents" on storage.objects;
create policy "candidates read own admission documents" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'admission-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "candidates delete own admission documents" on storage.objects;
create policy "candidates delete own admission documents" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'admission-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "school staff read admission documents" on storage.objects;
create policy "admissions staff read admission documents" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'admission-documents'
    and (
      (select private.is_platform_admin())
      or (
        (storage.foldername(name))[1] in (
          select a.candidate_id::text
          from public.applications a
          where a.school_id = (select private.current_school_id())
        )
        and (select private.has_school_capability('admissions_read'))
      )
    )
  );

-- Re-assert the private bucket contract (size, MIME allow-list) on every
-- environment where this migration runs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'admission-documents', 'admission-documents', false, 10485760,
  array['application/pdf','image/jpeg','image/png','image/webp','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Remove internal notes from historical timeline snapshots before exposing
-- the candidate event feed. Future snapshots are redacted by the trigger above.
update public.application_events
set old_data = case when old_data is null then null else old_data - 'admin_notes' end,
    new_data = case when new_data is null then null else new_data - 'admin_notes' end
where (old_data is not null and old_data ? 'admin_notes')
   or (new_data is not null and new_data ? 'admin_notes');

commit;
