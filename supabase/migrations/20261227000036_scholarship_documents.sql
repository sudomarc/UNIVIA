-- UNIVIA — Justificatifs joints aux décisions de bourse (#314).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Dépôt : director uniquement. Lecture : director et comptabilité.
-- Admin/registrar/teacher sont refusés, y compris en accès Storage direct :
-- le préfixe <school_uuid>/scholarships/ du bucket privé school-documents
-- est resserré ci-dessous sans changer les autres ressources du bucket.
-- Historique append-only : ni modification ni suppression d'une pièce
-- enregistrée (métadonnées et objet).

begin;

create table if not exists public.scholarship_documents (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  scholarship_id uuid not null
    references public.scholarships(id) on delete restrict,
  file_name text not null check (length(btrim(file_name)) between 1 and 255),
  mime_type text not null check (mime_type in (
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp'
  )),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  storage_path text not null unique,
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (
    storage_path like school_id::text || '/scholarships/'
      || scholarship_id::text || '/%'
  )
);

create index if not exists scholarship_documents_school_idx
  on public.scholarship_documents (school_id, scholarship_id, created_at);

alter table public.scholarship_documents enable row level security;
revoke all on public.scholarship_documents from anon, authenticated;
grant select, insert on public.scholarship_documents to authenticated;
grant all on public.scholarship_documents to service_role;

drop policy if exists "director accountant read scholarship documents"
  on public.scholarship_documents;
create policy "director accountant read scholarship documents"
  on public.scholarship_documents
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'accountant')
  );

drop policy if exists "director insert scholarship documents"
  on public.scholarship_documents;
create policy "director insert scholarship documents"
  on public.scholarship_documents
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'director'
    and uploaded_by = (select auth.uid())
    and exists (
      select 1 from public.scholarships s
      where s.id = scholarship_id
        and s.school_id = school_id
    )
  );

-- Append-only même pour le directeur : aucune policy update/delete, et un
-- trigger refuse toute mutation directe.
create or replace function private.guard_scholarship_document_immutable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'scholarship_document_immutable';
end;
$$;

revoke all on function private.guard_scholarship_document_immutable()
  from public, anon, authenticated;

drop trigger if exists scholarship_documents_immutable
  on public.scholarship_documents;
create trigger scholarship_documents_immutable
  before update or delete on public.scholarship_documents
  for each row execute function private.guard_scholarship_document_immutable();

-- Resserrer le préfixe scholarships du bucket privé. Les autres ressources
-- conservent exactement les rôles historiques.
drop policy if exists "school documents read own school" on storage.objects;
create policy "school documents read own school" on storage.objects
for select to authenticated
using (
  bucket_id = 'school-documents'
  and (storage.foldername(name))[1] = (select private.current_school_id())::text
  and (
    (
      (storage.foldername(name))[2] = 'scholarships'
      and (select private.current_school_role()) in ('director', 'accountant')
    )
    or (
      (storage.foldername(name))[2] is distinct from 'scholarships'
      and (select private.current_school_role())
        in ('director', 'admin', 'accountant', 'registrar')
    )
  )
);

drop policy if exists "school documents upload own school" on storage.objects;
create policy "school documents upload own school" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'school-documents'
  and (storage.foldername(name))[1] = (select private.current_school_id())::text
  and (
    (
      (storage.foldername(name))[2] = 'scholarships'
      and (select private.current_school_role()) = 'director'
    )
    or (
      (storage.foldername(name))[2] is distinct from 'scholarships'
      and (select private.current_school_role())
        in ('director', 'admin', 'accountant', 'registrar')
    )
  )
);

drop policy if exists "school documents update own school" on storage.objects;
create policy "school documents update own school" on storage.objects
for update to authenticated
using (
  bucket_id = 'school-documents'
  and (storage.foldername(name))[1] = (select private.current_school_id())::text
  and (storage.foldername(name))[2] is distinct from 'scholarships'
  and (select private.current_school_role())
    in ('director', 'admin', 'accountant', 'registrar')
)
with check (
  bucket_id = 'school-documents'
  and (storage.foldername(name))[1] = (select private.current_school_id())::text
  and (storage.foldername(name))[2] is distinct from 'scholarships'
  and (select private.current_school_role())
    in ('director', 'admin', 'accountant', 'registrar')
);

-- Suppression : historique inchangé hors scholarships. Pour scholarships,
-- seul un objet orphelin sans métadonnée enregistrée peut être nettoyé par
-- le directeur (échec d'insertion après upload) ; une pièce enregistrée
-- est non supprimable.
drop policy if exists "school documents delete own school" on storage.objects;
create policy "school documents delete own school" on storage.objects
for delete to authenticated
using (
  bucket_id = 'school-documents'
  and (storage.foldername(name))[1] = (select private.current_school_id())::text
  and (
    (
      (storage.foldername(name))[2] = 'scholarships'
      and (select private.current_school_role()) = 'director'
      and not exists (
        select 1 from public.scholarship_documents d
        where d.storage_path = storage.objects.name
      )
    )
    or (
      (storage.foldername(name))[2] is distinct from 'scholarships'
      and (select private.current_school_role()) in ('director', 'admin')
    )
  )
);

commit;
