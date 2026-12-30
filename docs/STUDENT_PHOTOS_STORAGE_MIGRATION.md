# Photos élèves — privatisation du stockage (#162)

**Décision Patrick du 2026-12-30** : privatiser les photos élèves avec
sauvegarde et rollback, dès le jeton Supabase renouvelé. Ce document est le
runbook d'exécution. **Rien n'a été appliqué en Production par la PR qui
l'introduit** : ni bucket modifié, ni objet copié/déplacé/supprimé, ni
`photo_url` réécrit.

## État connu (inventaires lecture seule consignés sur #162)

- Bucket `students` : `public = true`, **0 objet** aux contrôles des
  2026-11-29, 12-06 et 12-16.
- Bucket `student-photos` : absent de Production au 2026-12-16.
- Bucket `school-documents` : privé.
- `students.photo_url` : 1 404 valeurs non nulles, toutes root-relative
  `/students/...` (assets versionnés), aucune référence `students/...`
  ni URL absolue. Aucun fichier réel n'a été téléchargé ni inspecté.
- Code : résolution fail-closed (aucune URL publique construite pour le
  legacy), bucket privé servi uniquement par URL signée serveur après
  contrôle tenant + rôle (`director`/`admin`/`registrar`), durée bornée
  60 s–1 h (`src/lib/student-photo-url.ts`,
  `src/app/api/student-photos/signed-url/route.ts`).

Ces constats datent : ils doivent être **re-vérifiés en lecture seule**
juste avant l'exécution, avec le jeton renouvelé.

## Préconditions bloquantes (toutes requises)

1. Jeton Supabase renouvelé par Patrick via le flux sécurisé (jamais en
   chat, jamais commité), périmètre minimal.
2. Sauvegarde Production vérifiée (base + inventaire Storage), avec
   restauration testée ou, à défaut, point de restauration confirmé.
3. Revue humaine du plan et de la migration
   `supabase/migrations/20270104000200_student_photos_privatisation.sql`.
4. Fenêtre d'exécution choisie ; aucun upload photo pendant l'opération.

## Séquence d'exécution

### 1. Inventaire métadonnées (lecture seule, aucun fichier ouvert)

```sql
select id, public from storage.buckets order by id;
select bucket_id, count(*) from storage.objects group by bucket_id;
select
  count(*) filter (where photo_url like '/students/%') as assets_racine,
  count(*) filter (where photo_url like 'students/%') as legacy_bucket,
  count(*) filter (where photo_url like 'student-photos/%') as prive,
  count(*) filter (where photo_url is not null) as total_non_null
from public.students;
```

Exporter ce résultat (comptages seulement) dans le commentaire #162.

### 2. Cas A — bucket legacy vide (état attendu)

Appliquer la migration `20270104000200` : elle provisionne le bucket
privé `student-photos`, ré-affirme les policies tenant/rôle, retire les
anciennes policies d'écriture et rend `students` privé. Elle **échoue
explicitement** si le bucket legacy contient des objets : dans ce cas,
passer au cas B, ne pas contourner.

### 3. Cas B — objets présents dans le bucket legacy

1. Lister les métadonnées (nom, taille, dates) — ne pas télécharger les
   images pour « regarder ».
2. Rattacher chaque objet à un établissement via les références
   `students.photo_url` ; tout objet sans référence ou ambigu est mis de
   côté et signalé, jamais deviné.
3. Copier côté serveur (service_role, jamais côté client) vers
   `student-photos/<school_id>/<fichier>`, sans écraser (`upsert: false`).
4. Vérifier : comptage avant = comptage après par établissement, tailles
   égales, échantillon d'URLs signées fonctionnel pour le bon tenant et
   refusé pour un autre tenant.
5. Basculer les références dans une transaction, après sauvegarde de la
   colonne :

   ```sql
   -- sauvegarde des références avant bascule
   create table if not exists private.photo_url_backup_162 as
     select id, school_id, photo_url, now() as backed_up_at
     from public.students where photo_url like 'students/%';
   ```

   Puis `update` ciblé par établissement, comptage de lignes modifiées
   comparé à l'inventaire.
6. Rejouer la migration `20270104000200` une fois le legacy vide de
   références ; la suppression des objets legacy et du bucket est une
   étape **séparée, ultérieure**, après validation complète — pas dans
   la même fenêtre.

### 4. Vérification post-exécution

- `storage.buckets` : `students.public = false`,
  `student-photos.public = false`.
- Policies `storage.objects` du bucket privé relues (tenant + rôle).
- URL signée : OK pour le personnel du bon établissement, refusée
  cross-tenant et pour les rôles non autorisés ; étudiant/parent en
  lecture seule ne peuvent ni lister ni signer.
- Assets root-relative `/students/...` toujours servis (démo et dossiers
  existants non cassés).
- Résultat chiffré commenté sur #162 avant toute clôture.

## Rollback

- Cas A : `update storage.buckets set public = true where id = 'students';`
  (aucun objet n'existait ; le code reste fail-closed, donc aucune URL
  publique n'est régénérée par l'application).
- Cas B : restaurer `photo_url` depuis `private.photo_url_backup_162`,
  puis seulement ensuite rouvrir le bucket legacy si nécessaire. Les
  copies privées sont conservées jusqu'à validation, jamais supprimées
  pendant un rollback.
- Toute divergence de comptage = arrêt, pas de « correction » manuelle
  silencieuse : commenter #162 avec les chiffres.

## Interdits

- Aucun nouveau fichier privé dans le bucket public legacy.
- Aucun fichier réel copié vers un environnement de test ; fixtures
  synthétiques uniquement.
- Aucune clé `service_role` côté client, dans les logs ou dans Git.
- Aucune suppression du bucket legacy dans la fenêtre de privatisation.
