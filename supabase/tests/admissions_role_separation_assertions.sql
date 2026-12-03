-- Synthetic PostgreSQL assertions for Admissions role isolation and decision authority.
grant usage on schema auth, storage to authenticated;
grant execute on function auth.uid() to authenticated;
grant select on storage.objects to authenticated;
alter table storage.objects enable row level security;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create or replace function private.current_school_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select school_id
  from public.school_memberships
  where user_id = (select auth.uid())
    and status = 'active'
  limit 1
$$;

create or replace function private.current_school_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role
  from public.school_memberships
  where user_id = (select auth.uid())
    and status = 'active'
  limit 1
$$;

grant execute on function private.current_school_id() to authenticated;
grant execute on function private.current_school_role() to authenticated;

insert into auth.users(id) values
  ('33333333-3333-4333-8333-333333333333'),
  ('44444444-4444-4444-8444-444444444444'),
  ('55555555-5555-4555-8555-555555555555'),
  ('66666666-6666-4666-8666-666666666666'),
  ('99999999-9999-4999-8999-999999999999');

insert into public.school_memberships(school_id, user_id, role, status) values
  ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333', 'admissions', 'active'),
  ('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444', 'director', 'active'),
  ('11111111-1111-4111-8111-111111111111', '55555555-5555-4555-8555-555555555555', 'registrar', 'active'),
  ('22222222-2222-4222-8222-222222222222', '66666666-6666-4666-8666-666666666666', 'admissions', 'active'),
  ('11111111-1111-4111-8111-111111111111', '99999999-9999-4999-8999-999999999999', 'admin', 'active');

insert into public.admission_programs(id, school_id, program_id, academic_year_id, is_published)
values
  ('bbbbbbbb-0000-4000-8000-000000000008', '22222222-2222-4222-8222-222222222222',
   'bbbbbbbb-0000-4000-8000-000000000004', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true)
on conflict (id) do nothing;

insert into public.candidates(id, email, password_hash, full_name)
values ('88888888-8888-4888-8888-888888888888', 'candidate-c@example.invalid', 'synthetic-hash', 'Synthetic Candidate C')
on conflict (id) do nothing;

insert into public.applications(id, candidate_id, admission_program_id, school_id, reference, status)
values
  ('77777777-7777-4777-8777-777777777777', '88888888-8888-4888-8888-888888888888',
   'aaaaaaaa-0000-4000-8000-000000000008', '11111111-1111-4111-8111-111111111111',
   'SYNTHETIC-ROLE-APP', 'under_review'),
  ('bbbbbbbb-0000-4000-8000-000000000009', 'bbbbbbbb-0000-4000-8000-000000000007',
   'bbbbbbbb-0000-4000-8000-000000000008', '22222222-2222-4222-8222-222222222222',
   'SYNTHETIC-OTHER-SCHOOL-APP', 'submitted')
on conflict (id) do nothing;

insert into public.application_documents(application_id, document_type, file_name, file_size, mime_type, storage_path)
values (
  '77777777-7777-4777-8777-777777777777',
  'identity',
  'synthetic-document.pdf',
  128,
  'application/pdf',
  '88888888-8888-4888-8888-888888888888/77777777-7777-4777-8777-777777777777/synthetic-document.pdf'
);

insert into storage.objects(bucket_id, name)
values ('admission-documents', '88888888-8888-4888-8888-888888888888/77777777-7777-4777-8777-777777777777/synthetic-document.pdf');

set role authenticated;
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);

do $$
declare
  visible_count integer;
begin
  select count(*) into visible_count
  from public.applications
  where id = '77777777-7777-4777-8777-777777777777';
  if visible_count <> 1 then
    raise exception 'admissions_role_cannot_read_own_school_application';
  end if;

  select count(*) into visible_count
  from public.applications
  where id = 'bbbbbbbb-0000-4000-8000-000000000009';
  if visible_count <> 0 then
    raise exception 'admissions_role_can_read_other_school_application';
  end if;

  select count(*) into visible_count
  from public.application_documents
  where application_id = '77777777-7777-4777-8777-777777777777';
  if visible_count <> 1 then
    raise exception 'admissions_role_cannot_read_own_school_documents';
  end if;

  select count(*) into visible_count
  from storage.objects
  where bucket_id = 'admission-documents';
  if visible_count <> 1 then
    raise exception 'admissions_role_cannot_read_own_school_storage';
  end if;

  update public.applications
  set admin_notes = 'Synthetic admissions note'
  where id = '77777777-7777-4777-8777-777777777777';
  if not found then
    raise exception 'admissions_role_cannot_update_internal_notes';
  end if;

  if not exists (
    select 1 from public.application_events
    where application_id = '77777777-7777-4777-8777-777777777777'
      and actor_role = 'admissions'
  ) then
    raise exception 'admissions_role_audit_actor_missing';
  end if;

  begin
    update public.applications
    set status = 'accepted', decided_at = now(), decided_by = auth.uid()
    where id = '77777777-7777-4777-8777-777777777777';
    raise exception 'admissions_role_was_allowed_to_accept_application';
  exception when insufficient_privilege then
    null;
  end;

  begin
    update public.admission_programs
    set prerequisites = 'should not be writable by admissions'
    where id = 'aaaaaaaa-0000-4000-8000-000000000008';
    if found then
      raise exception 'admissions_role_can_manage_admission_program_configuration';
    end if;
  exception when insufficient_privilege then
    null;
  end;
end
$$;

select set_config('request.jwt.claim.sub', '99999999-9999-4999-8999-999999999999', false);
do $$
begin
  begin
    update public.applications
    set status = 'rejected', decided_at = now(), decided_by = auth.uid()
    where id = '77777777-7777-4777-8777-777777777777';
    raise exception 'school_admin_was_allowed_to_reject_application';
  exception when insufficient_privilege then
    null;
  end;
end
$$;

select set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', false);
do $$
declare
  visible_count integer;
begin
  select count(*) into visible_count
  from public.applications
  where id = '77777777-7777-4777-8777-777777777777';
  if visible_count <> 0 then
    raise exception 'registrar_can_read_admissions_application';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', false);
do $$
begin
  update public.applications
  set status = 'accepted', decided_at = now(), decided_by = auth.uid(),
      decision_reason = 'Approved by director after review'
  where id = '77777777-7777-4777-8777-777777777777';
  if not found then
    raise exception 'director_cannot_accept_application';
  end if;

  if not exists (
    select 1 from public.application_events
    where application_id = '77777777-7777-4777-8777-777777777777'
      and event_type = 'accepted'
      and actor_role = 'director'
  ) then
    raise exception 'director_decision_audit_event_missing';
  end if;
end
$$;

-- Prepare the candidate's additional-documents window as the trusted fixture owner.
reset role;
select set_config('request.jwt.claim.sub', '', false);
update public.applications
set status = 'additional_docs_requested'
where id = '77777777-7777-4777-8777-777777777777';
set role authenticated;

-- Candidate JWT: verified documents cannot be inserted and institutional
-- metadata cannot be changed in the same UPDATE that withdraws an application.
select set_config('request.jwt.claim.sub', '88888888-8888-4888-8888-888888888888', false);
do $$
begin
  begin
    insert into public.application_documents (
      application_id, document_type, file_name, file_size, mime_type, storage_path,
      verified, verified_by, verified_at, verification_status
    ) values (
      '77777777-7777-4777-8777-777777777777', 'identity', 'forged.pdf', 128,
      'application/pdf', '88888888-8888-4888-8888-888888888888/forged.pdf',
      true, '44444444-4444-4444-8444-444444444444', now(), 'verified'
    );
    raise exception 'candidate_inserted_preverified_document';
  exception when insufficient_privilege then
    null;
  end;

  begin
    update public.applications
    set status = 'withdrawn', admin_notes = 'candidate tampering'
    where id = '77777777-7777-4777-8777-777777777777';
    raise exception 'candidate_changed_institutional_fields_while_withdrawing';
  exception when insufficient_privilege then
    null;
  end;

  if exists (
    select 1
    from public.application_events
    where application_id = '77777777-7777-4777-8777-777777777777'
      and (coalesce(old_data, '{}'::jsonb) ? 'admin_notes'
        or coalesce(new_data, '{}'::jsonb) ? 'admin_notes')
  ) then
    raise exception 'candidate_timeline_exposes_internal_admin_notes';
  end if;
end
$$;

reset role;
select 'Admissions role separation assertions passed' as result;
