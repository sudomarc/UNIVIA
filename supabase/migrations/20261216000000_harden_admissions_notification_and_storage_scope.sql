-- Admissions hardening: inferable notification dedupe and application-scoped Storage access.
-- Additive correction: do not edit earlier migrations or migrate existing file objects.

begin;

-- Both notification writers use ON CONFLICT (dedupe_key). A partial unique
-- index cannot be inferred without repeating its predicate in both INSERTs.
-- PostgreSQL unique indexes allow multiple NULL values, so a full index is safe.
drop index if exists public.candidate_notifications_dedupe_uidx;
create unique index candidate_notifications_dedupe_uidx
  on public.candidate_notifications (dedupe_key);

-- Object keys are candidate_id/application_id/random_filename. Bind every
-- Storage permission to both IDs; a candidate may apply to multiple schools.
drop policy if exists "candidates upload own admission documents" on storage.objects;
create policy "candidates upload own admission documents" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'admission-documents'
    and array_length(storage.foldername(name), 1) >= 3
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.applications a
      where a.id::text = (storage.foldername(name))[2]
        and a.candidate_id = (select auth.uid())
        and a.status in ('draft', 'submitted')
    )
  );

drop policy if exists "candidates read own admission documents" on storage.objects;
create policy "candidates read own admission documents" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'admission-documents'
    and array_length(storage.foldername(name), 1) >= 3
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.applications a
      where a.id::text = (storage.foldername(name))[2]
        and a.candidate_id = (select auth.uid())
    )
  );

drop policy if exists "candidates delete own admission documents" on storage.objects;
create policy "candidates delete own admission documents" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'admission-documents'
    and array_length(storage.foldername(name), 1) >= 3
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.applications a
      where a.id::text = (storage.foldername(name))[2]
        and a.candidate_id = (select auth.uid())
        and a.status in ('draft', 'submitted')
    )
  );

drop policy if exists "admissions staff read admission documents" on storage.objects;
create policy "admissions staff read admission documents" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'admission-documents'
    and array_length(storage.foldername(name), 1) >= 3
    and exists (
      select 1
      from public.applications a
      where a.id::text = (storage.foldername(name))[2]
        and a.candidate_id::text = (storage.foldername(name))[1]
        and a.school_id = (select private.current_school_id())
    )
    and (select private.has_school_capability('admissions_read'))
  );

commit;
