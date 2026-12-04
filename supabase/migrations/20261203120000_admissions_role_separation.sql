-- Separate admissions processing from academic administration.
begin;

alter table public.school_memberships
  drop constraint if exists school_memberships_role_check;
alter table public.school_memberships
  add constraint school_memberships_role_check
  check (role in ('director', 'admin', 'accountant', 'registrar', 'teacher', 'admissions'));

-- The base admissions audit constraint predates the dedicated Admissions role.
-- Extend it additively so events keep the real actor role instead of failing.
alter table public.application_events
  drop constraint if exists application_events_actor_role_check;
alter table public.application_events
  add constraint application_events_actor_role_check
  check (actor_role in ('candidate', 'admin', 'registrar', 'director', 'dev', 'admissions'));

drop policy if exists "school staff manage admission programs" on public.admission_programs;
drop policy if exists "school staff read admission programs" on public.admission_programs;
drop policy if exists "school admins manage admission programs" on public.admission_programs;

create policy "school staff read admission programs" on public.admission_programs
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (
      school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director', 'admin', 'admissions')
    )
  );

create policy "school admins manage admission programs" on public.admission_programs
  for all to authenticated
  using (
    (select private.is_platform_admin())
    or (
      school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director', 'admin')
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director', 'admin')
    )
  );

drop policy if exists "school staff read applications" on public.applications;
drop policy if exists "school staff manage applications" on public.applications;
drop policy if exists "school staff update applications" on public.applications;
drop policy if exists "platform admins manage applications" on public.applications;

create policy "school staff read applications" on public.applications
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (
      school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director', 'admin', 'admissions')
    )
  );

create policy "school staff update applications" on public.applications
  for update to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'admissions')
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'admissions')
  );

create policy "platform admins manage applications" on public.applications
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

drop policy if exists "school staff read application documents" on public.application_documents;
drop policy if exists "school staff insert application documents" on public.application_documents;
drop policy if exists "school staff update application documents" on public.application_documents;
drop policy if exists "school staff delete application documents" on public.application_documents;

create policy "school staff read application documents" on public.application_documents
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.current_school_role()) in ('director', 'admin', 'admissions')
    )
  );

create policy "school admins insert application documents" on public.application_documents
  for insert to authenticated
  with check (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.current_school_role()) in ('director', 'admin')
    )
  );

create policy "school admins update application documents" on public.application_documents
  for update to authenticated
  using (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.current_school_role()) in ('director', 'admin')
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.current_school_role()) in ('director', 'admin')
    )
  );

create policy "school admins delete application documents" on public.application_documents
  for delete to authenticated
  using (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.current_school_role()) in ('director', 'admin')
    )
  );

drop policy if exists "school staff read application events" on public.application_events;
create policy "school staff read application events" on public.application_events
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.current_school_role()) in ('director', 'admin', 'admissions')
    )
  );

drop policy if exists "school staff read admission documents" on storage.objects;
create policy "school staff read admission documents" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'admission-documents'
    and (
      (select private.is_platform_admin())
      or (
        (storage.foldername(name))[1] in (
          select candidate_id::text from public.applications
          where school_id = (select private.current_school_id())
        )
        and (select private.current_school_role()) in ('director', 'admin', 'admissions')
      )
    )
  );

create or replace function private.enforce_admission_application_staff_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_role text := (select private.current_school_role());
  platform_admin boolean := (select private.is_platform_admin());
begin
  if platform_admin then
    if new.status is distinct from old.status
      or new.decided_at is distinct from old.decided_at
      or new.decided_by is distinct from old.decided_by then
      raise exception using errcode = '42501', message = 'decision_direction_requise';
    end if;
    return new;
  end if;

  if actor_role is null then
    return new;
  end if;

  if actor_role not in ('director', 'admin', 'admissions') then
    raise exception using errcode = '42501', message = 'permission_admissions_requise';
  end if;

  if new.candidate_id is distinct from old.candidate_id
    or new.admission_program_id is distinct from old.admission_program_id
    or new.school_id is distinct from old.school_id
    or new.reference is distinct from old.reference
    or new.form_data is distinct from old.form_data
    or new.documents is distinct from old.documents
    or new.submitted_at is distinct from old.submitted_at
    or new.created_at is distinct from old.created_at then
    raise exception using errcode = '42501', message = 'champs_candidature_non_modifiables';
  end if;

  if new.status is distinct from old.status then
    if not (
      case old.status
        when 'draft' then new.status in ('submitted', 'withdrawn')
        when 'submitted' then new.status in ('under_review', 'additional_docs_requested', 'withdrawn')
        when 'under_review' then new.status in ('additional_docs_requested', 'accepted', 'rejected')
        when 'additional_docs_requested' then new.status in ('submitted', 'under_review', 'accepted', 'rejected', 'withdrawn')
        when 'rejected' then new.status = 'withdrawn'
        else false
      end
    ) then
      raise exception using errcode = '42501', message = 'transition_admissions_invalide';
    end if;

    if new.status in ('accepted', 'rejected') then
      if actor_role <> 'director' then
        raise exception using errcode = '42501', message = 'decision_direction_requise';
      end if;
      if new.decided_by is distinct from (select auth.uid()) or new.decided_at is null then
        raise exception using errcode = '42501', message = 'acteur_decision_invalide';
      end if;
    end if;
  end if;

  if new.reviewed_at is distinct from old.reviewed_at
    or new.reviewed_by is distinct from old.reviewed_by then
    if old.status is not distinct from new.status
      or new.status not in ('under_review', 'additional_docs_requested')
      or new.reviewed_by is distinct from (select auth.uid()) then
      raise exception using errcode = '42501', message = 'acteur_instruction_invalide';
    end if;
  end if;

  if new.decided_at is distinct from old.decided_at
    or new.decided_by is distinct from old.decided_by then
    if actor_role <> 'director'
      or new.status not in ('accepted', 'rejected')
      or new.decided_by is distinct from (select auth.uid())
      or new.decided_at is null then
      raise exception using errcode = '42501', message = 'decision_direction_requise';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_admission_application_staff_update() from public, anon, authenticated;
drop trigger if exists enforce_admission_application_staff_update on public.applications;
create trigger enforce_admission_application_staff_update
  before update on public.applications
  for each row execute function private.enforce_admission_application_staff_update();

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
begin
  if tg_op = 'DELETE' then
    return old;
  end if;

  if tg_op = 'INSERT' then
    new_row := to_jsonb(new);
    row_id := (new_row ->> 'id')::uuid;
  elsif tg_op = 'UPDATE' then
    old_row := to_jsonb(old);
    new_row := to_jsonb(new);
    row_id := (new_row ->> 'id')::uuid;
  end if;

  actor_id := (select auth.uid());
  actor_role := coalesce(
    (select private.current_school_role()),
    (select private.current_app_role()),
    'candidate'
  );

  insert into public.application_events (
    application_id, event_type, actor_id, actor_role,
    old_data, new_data
  ) values (
    row_id,
    case
      when tg_op = 'INSERT' then 'created'
      when tg_op = 'UPDATE' then
        case
          when old.status = 'draft' and new.status = 'submitted' then 'submitted'
          when old.status = 'draft' and new.status = 'draft' then 'draft_saved'
          when old.status = 'submitted' and new.status = 'under_review' then 'review_started'
          when old.status = 'under_review' and new.status = 'additional_docs_requested' then 'additional_docs_requested'
          when old.status = 'additional_docs_requested' and new.status = 'submitted' then 'additional_docs_provided'
          when new.status = 'accepted' then 'accepted'
          when new.status = 'rejected' then 'rejected'
          when new.status = 'withdrawn' then 'withdrawn'
          when new.status = 'cancelled' then 'cancelled'
          else 'updated'
        end
      else 'deleted'
    end,
    actor_id, actor_role, old_row, new_row
  );

  return new;
end;
$$;

revoke all on function private.audit_application_change() from public, anon, authenticated;

commit;
