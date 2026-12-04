-- Provision the private student-photo bucket and stop new public writes.
-- Never migrate or delete legacy objects automatically. Abort if the old bucket
-- contains objects so they can be inventoried and migrated with an approved plan.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'student-photos',
  'student-photos',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

do $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'students') then
    raise exception 'legacy_students_bucket_not_empty_inventory_and_migrate_before_privatising';
  end if;
end;
$$;

update storage.buckets
set public = false,
    updated_at = now()
where id = 'students';

-- The private bucket is the only supported destination for new student photos.
drop policy if exists "admin upload student photos" on storage.objects;
drop policy if exists "admin update student photos" on storage.objects;
drop policy if exists "admin delete student photos" on storage.objects;
drop policy if exists "admin list student photos" on storage.objects;

commit;
