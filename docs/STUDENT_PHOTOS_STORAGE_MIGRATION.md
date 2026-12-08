# Procédure de migration des photos d'élèves vers le stockage privé

Cette procédure décrit les étapes pour migrer les objets existants du bucket public `students` vers le bucket privé `student-photos`, avec isolation par établissement.

## État Production vérifié le 8 décembre 2026 — lecture seule

- Bucket `students` : public, mais 0 objet.
- Bucket `student-photos` : absent de Production.
- Bucket `school-documents` : privé.
- Bucket `admission-documents` : absent.
- `students.photo_url` : 1 404 valeurs non nulles, toutes de forme root-relative `/students/...`; aucune URL absolue et aucun objet correspondant dans le bucket `students`.
- Aucun fichier réel n'a été téléchargé, ouvert ou inspecté. Ces chemins ne prouvent pas que les images résident dans Storage, ni qu'elles sont servies avec une autorisation adaptée.

**Cette procédure est un plan, pas un état d'exécution.** Les migrations citées ci-dessous ne sont pas installées en Production à la date de ce contrôle. Ne pas exécuter les étapes, changer la visibilité d'un bucket, déplacer/supprimer des fichiers ou réécrire `photo_url` sans inventaire des destinations, contrôle d'intégrité, sauvegarde vérifiée, rollback et autorisation explicite. Aucun nouveau fichier réel ne doit être envoyé dans le bucket public `students`.

## Prérequis

- Migration `20261203160000_provision_private_student_photo_bucket.sql` appliquée (bucket privé créé, bucket legacy rendu privé)
- Migration `20261203000000_student_photos_private_storage.sql` appliquée (policies RLS)
- Accès `service_role` Supabase Production
- Sauvegarde vérifiée de la base de données Production

## 1. Inventaire des objets legacy

```sql
-- Compter les objets dans le bucket legacy
SELECT count(*) FROM storage.objects WHERE bucket_id = 'students';

-- Lister les objets avec leurs métadonnées
SELECT id, name, metadata, created_at
FROM storage.objects
WHERE bucket_id = 'students'
ORDER BY created_at;
```

## 2. Identifier les références photo_url en base

```sql
-- Voir la répartition des formats photo_url
SELECT photo_url, count(*) as count
FROM students
WHERE photo_url IS NOT NULL
GROUP BY photo_url
ORDER BY count DESC;
```

Formats attendus :
- `/students/verifycheck-student-boy.png` (asset racine public, à conserver)
- `students/verifycheck-student-boy.png` (bucket public legacy, à migrer)
- `student-photos/<school_id>/filename.png` (déjà privé, ne pas toucher)

## 3. Plan de migration par établissement

Pour chaque école ayant des photos dans le bucket legacy :

1. **Lister les objets de l'école** (si le bucket legacy utilise un dossier par école) :
   ```sql
   SELECT name FROM storage.objects
   WHERE bucket_id = 'students'
   AND name LIKE '<school_id>/%';
   ```

2. **Copier vers le bucket privé** (côté serveur avec service_role) :
   ```bash
   # Pour chaque objet
   # Télécharger depuis 'students/<school_id>/filename.png'
   # Uploader vers 'student-photos/<school_id>/filename.png'
   ```

3. **Mettre à jour students.photo_url** :
   ```sql
   UPDATE students
   SET photo_url = 'student-photos/' || school_id || '/' || filename
   WHERE photo_url = 'students/' || school_id || '/' || filename
   AND school_id = '<school_id>';
   ```

## 4. Script de migration automatisé

Utiliser un script Node.js avec service_role (exemple) :

```typescript
// migrate-student-photos.ts
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(url, serviceKey);

// 1. Lister tous les objets legacy
const { data: objects } = await supabase.storage
  .from('students')
  .list('', { limit: 10000 });

// 2. Pour chaque objet, copier vers le bucket privé
for (const obj of objects) {
  const { data: file } = await supabase.storage
    .from('students')
    .download(obj.name);
  
  if (file) {
    await supabase.storage
      .from('student-photos')
      .upload(obj.name, file, { upsert: true });
  }
}

// 3. Mettre à jour la base de données
// (Nécessite de mapper school_id depuis le nom du fichier ou les métadonnées)
```

## 5. Vérification post-migration

```sql
-- Vérifier qu'aucun objet ne reste dans le bucket legacy
SELECT count(*) FROM storage.objects WHERE bucket_id = 'students';
-- Doit retourner 0

-- Vérifier les URLs dans students
SELECT photo_url, count(*)
FROM students
WHERE photo_url IS NOT NULL
GROUP BY photo_url;

-- Aucune entrée ne doit commencer par 'students/'
-- Les entrées '/students/...' (assets racine) sont conservées
-- Les entrées 'student-photos/<school_id>/...' sont les nouvelles
```

## 6. Contrôle d'intégrité

```sql
-- Compter les photos avant/après migration
-- Avant : SELECT count(*) FROM students WHERE photo_url LIKE 'students/%';
-- Après : SELECT count(*) FROM students WHERE photo_url LIKE 'student-photos/%';

-- Vérifier l'isolation tenant
SELECT s.id, s.school_id, s.photo_url
FROM students s
WHERE s.photo_url LIKE 'student-photos/%'
AND split_part(s.photo_url, '/', 2) != s.school_id::text;
-- Doit retourner 0 lignes (aucun cross-tenant)
```

## 7. Rollback

En cas de problème :

```sql
-- 1. Rétablir les anciennes photo_url (si sauvegarde effectuée)
-- UPDATE students SET photo_url = '<valeur_sauvegardée>' WHERE ...;

-- 2. Rendre le bucket legacy public à nouveau
UPDATE storage.buckets SET public = true WHERE id = 'students';

-- 3. Recréer les policies legacy sur 'students'
-- (Voir migration 2026-11-24_student_photos_storage.sql)
```

## 8. Suppression du bucket legacy (après validation complète)

```sql
-- Supprimer les policies legacy
DROP POLICY IF EXISTS "admin upload student photos" ON storage.objects;
DROP POLICY IF EXISTS "admin update student photos" ON storage.objects;
DROP POLICY IF EXISTS "admin delete student photos" ON storage.objects;
DROP POLICY IF EXISTS "authenticated read student photos" ON storage.objects;

-- Supprimer le bucket (après confirmation que tout est migré)
DELETE FROM storage.buckets WHERE id = 'students';
```

## Checklist de validation Production

- [ ] Sauvegarde base de données effectuée et vérifiée
- [ ] Inventaire objets legacy documenté (nombre, tailles, écoles)
- [ ] Migration exécutée par établissement avec logs
- [ ] Comptabilité vérifiée : même nombre de photos avant/après
- [ ] Isolation tenant validée (aucune photo accessible cross-tenant)
- [ ] URLs signées fonctionnelles dans l'application
- [ ] Assets racine `/students/*` toujours accessibles
- [ ] Tests automatisés passés
- [ ] Rollback testé et documenté
- [ ] Bucket legacy supprimé après validation finale