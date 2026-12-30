-- UNIVIA — Privatisation des photos élèves (#162).
-- Décision Patrick du 2026-12-30 : privatiser avec sauvegarde/rollback
-- dès le jeton Supabase renouvelé. Cette migration est PRÉPARÉE, pas
-- appliquée : application Production uniquement après inventaire
-- métadonnées, sauvegarde vérifiée, plan de retour et revue humaine,
-- selon docs/STUDENT_PHOTOS_STORAGE_MIGRATION.md. Aucun objet n'est
-- copié, déplacé ou supprimé par cette migration.
--
-- Effet : bucket privé student-photos provisionné (idempotent),
-- policies tenant/rôle ré-affirmées de façon idempotente, bucket
-- legacy students rendu privé UNIQUEMENT s'il est vide. S'il contient
-- des objets, la migration échoue explicitement : inventaire, copie
-- vérifiée (comptage + intégrité) et bascule des références d'abord,
-- jamais de privatisation aveugle par-dessus des fichiers réels.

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

-- Policies du bucket privé : personnel de l'établissement uniquement,
-- dossier = school_id. Ré-affirmées idempotemment (drop + create).
drop policy if exists "school staff read student photos" on storage.objects;
create policy "school staff read student photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'student-photos'
    and (storage.foldername(name))[1] = (select private.current_school_id())::text
    and (select private.current_school_role()) in ('director','admin','registrar')
  );

drop policy if exists "school staff upload student photos" on storage.objects;
create policy "school staff upload student photos" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'student-photos'
    and (storage.foldername(name))[1] = (select private.current_school_id())::text
    and (select private.current_school_role()) in ('director','admin','registrar')
  );

drop policy if exists "school staff update student photos" on storage.objects;
create policy "school staff update student photos" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'student-photos'
    and (storage.foldername(name))[1] = (select private.current_school_id())::text
    and (select private.current_school_role()) in ('director','admin','registrar')
  )
  with check (
    bucket_id = 'student-photos'
    and (storage.foldername(name))[1] = (select private.current_school_id())::text
    and (select private.current_school_role()) in ('director','admin','registrar')
  );

drop policy if exists "school leadership delete student photos" on storage.objects;
create policy "school leadership delete student photos" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'student-photos'
    and (storage.foldername(name))[1] = (select private.current_school_id())::text
    and (select private.current_school_role()) in ('director','admin')
  );

-- Aucun nouvel écrit public : anciennes policies d'écriture legacy retirées.
drop policy if exists "admin upload student photos" on storage.objects;
drop policy if exists "admin update student photos" on storage.objects;
drop policy if exists "admin delete student photos" on storage.objects;
drop policy if exists "admin list student photos" on storage.objects;

do $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'students') then
    raise exception 'legacy_students_bucket_not_empty_inventory_copy_verify_before_privatising';
  end if;
end;
$$;

update storage.buckets
set public = false,
    updated_at = now()
where id = 'students';

commit;
