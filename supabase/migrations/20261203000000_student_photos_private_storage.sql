-- UNIVIA — Migration des photos d'élèves vers stockage privé (Issue #162).
-- Le bucket public 'students' est remplacé par un bucket privé 'student-photos'.
-- Les URLs générées sont des URLs signées (court terme) constructibles côté serveur.

begin;

-- 1. Créer le bucket privé pour les photos d'élèves
-- NOTE: L'exécution réelle sur Supabase Dashboard nécessite :
-- INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
-- VALUES ('student-photos', 'student-photos', false, 5242880, ARRAY['image/png', 'image/jpeg', 'image/webp'])
-- ON CONFLICT (id) DO UPDATE SET public = false,
--   file_size_limit = excluded.file_size_limit,
--   allowed_mime_types = excluded.allowed_mime_types;

-- 2. Policies RLS pour le bucket privé 'student-photos'
-- Seul le personnel scolaire autorisé (director, admin, registrar) peut accéder
-- aux photos de LEUR établissement.

-- Lecture : personnel scolaire de l'établissement
create policy "school staff read student photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'student-photos'
    and (storage.foldername(name))[1] = (select private.current_school_id())::text
    and (select private.current_school_role()) in ('director','admin','registrar')
  );

-- Upload : personnel scolaire de l'établissement
create policy "school staff upload student photos" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'student-photos'
    and (storage.foldername(name))[1] = (select private.current_school_id())::text
    and (select private.current_school_role()) in ('director','admin','registrar')
  );

-- Mise à jour : personnel scolaire de l'établissement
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

-- Suppression : direction/admin uniquement
create policy "school leadership delete student photos" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'student-photos'
    and (storage.foldername(name))[1] = (select private.current_school_id())::text
    and (select private.current_school_role()) in ('director','admin')
  );

-- 3. Migration des données existantes du bucket public 'students' vers 'student-photos'
-- NOTE: Cette étape nécessite un script côté serveur (Service Role) pour copier les objets.
-- Les étapes manuelles sur Supabase Dashboard :
-- 1. Créer le bucket 'student-photos' (privé)
-- 2. Copier les objets de 'students' vers 'student-photos/<school_id>/'
-- 3. Mettre à jour la colonne students.photo_url pour utiliser le nouveau chemin
-- 4. Supprimer le bucket public 'students' après validation

-- Exemple de structure de destination :
-- student-photos/<school_id>/verifycheck-student-boy.png
-- student-photos/<school_id>/verifycheck-student-girl.png

-- 4. Mise à jour de la logique de construction d'URL côté application
-- La fonction studentPhotoSrc doit générer des URLs signées pour le bucket privé.
-- Cela se fait côté serveur via l'API Supabase (createSignedUrl).

-- 5. Suppression du bucket public 'students' après migration validée
-- DROP POLICY ... sur storage.objects pour bucket 'students'
-- DELETE FROM storage.objects WHERE bucket_id = 'students';
-- DELETE FROM storage.buckets WHERE id = 'students';

commit;