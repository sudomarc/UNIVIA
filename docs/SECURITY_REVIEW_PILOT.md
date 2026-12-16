# Revue de sécurité — périmètre pilote UNIVIA

**Issue :** #150 (étape 3)  
**Date :** 2026-12-16  
**Statut :** revue statique + preuves CI ; aucune mutation Production.

## 1. Périmètre revu

Cartes QR étudiantes, scanner PWA et mobile, présences, tableau de bord direction, isolation multi-établissements, Auth, Storage, exports.

## 2. Authentification et sessions

- Les routes tenant utilisent `resolveSchoolAccess` / `authorizeAcademicRequest` qui résolvent le membership à partir du slug demandé.
- Le Super Admin plateforme est distinct des rôles scolaires (ADR 0001).
- La protection contre les mots de passe compromis est implémentée côté application (`src/lib/auth-error.ts`) ; l'activation HaveIBeenPwned dans le Dashboard Supabase Production reste en attente d'autorisation (#315).
- Rate limiting appliqué sur les routes scan (`tenant:scan`), QR rotate (`tenant:students:qr-rotate`), verify-qr (`tenant:students:verify-qr`).

## 3. Isolation multi-établissements (RLS / tenant)

- Tests CI `postgres-tenant-isolation` et `postgres-platform-dev-tenant-rls` valident l'isolation et le contrôle négatif (bypass DEV détecté sans migration corrective).
- Tests statiques `tests/pilot-tenant-isolation.test.ts` et `tests/multi-tenant-isolation.test.ts` couvrent les parcours pilote (présences, élèves, photos, QR).
- Les grants PostgreSQL dangereux pour `authenticated` sont révoqués via migrations `20261130010500` et `20261225000001` (CI `postgres-acl`).

## 4. Cartes QR et scan

- Le QR ne porte aucune donnée personnelle ; le token est résolu côté serveur.
- Anti-doublon : index unique `attendance_one_per_student_course_conakry_day_idx` sur `(student_id, course_id, date locale Conakry)`.
- Le scan journalise chaque tentative (`log_student_qr_scan`) avec outcome et raison.
- La révocation est vérifiée via `is_student_qr_revoked` ; un QR révoqué retourne `qr_revoque` (410).
- La rotation QR génère un nouveau code opaque et invalide l'ancien (`previous_qr_revoked: true`).
- Le scanner mobile chiffre la file hors ligne (AES-GCM, clé dans SecureStore) et isole les entrées par compte/établissement (`origin`).
- La synchronisation mobile est idempotente : doublon serveur = confirmé, sans création de doublon.

## 5. Storage (photos étudiants)

- Bucket `student-photos` privé avec RLS tenant-scoped (migration `20261203000000` + `20261203160000`).
- CI `postgres-student-photos-private` vérifie isolation tenant, URLs signées, interdiction upload public.
- Bucket legacy `students` conservé `public=true` (0 objet) pour rétrocompatibilité ; suppression conditionnée à validation complète (#162).

## 6. Finance (module gelé pour le pilote)

- Les tables financières existent en Production ; la navigation est masquée mais les routes API restent accessibles.
- Les policies RLS financières sont corrigées côté dépôt (migrations `20261225000000` et `20261225000003`) ; CI `postgres-finance-rls/rbac` valide.
- Le bypass Super Admin est retiré des policies finance côté dépôt.
- L'application en Production reste conditionnée à autorisation explicite, sauvegarde et plan de retour (#130, #304).

## 7. Dépendances et CI

- CI `main` verte : typecheck, lint, tests (473), build web, jobs PostgreSQL.
- `npm audit` intégré à la CI (web + mobile).
- Dépendances mobile auditées (expo-sdk-compatible).

## 8. Risques résiduels (à accepter explicitement)

1. **Production non synchronisée** : 8 versions distantes vs 38 fichiers locaux. Aucune migration appliquée en Production.
2. **Bucket `students` public** : 0 objet actuellement, configuration à risque.
3. **Auth leaked password** : code prêt, activation Dashboard en attente d'autorisation.
4. **Performance indexes** : advisor non traité (17 FK sans index). Surveillance post-déploiement.
5. **RLS financières Production** : correction prête côté dépôt, non appliquée en Production.
6. **UAT réelle** : non exécutée. Go/No-Go non consigné.

## 9. Décision

La présente revue est une revue statique + preuves CI. Elle ne constitue pas un Go/No-Go pilote. La décision finale dépend de :
- l'exécution d'une UAT avec données synthétiques (#420) ;
- l'autorisation explicite pour toute mutation Production (#130) ;
- la consignation du Go/No-Go dans cette issue.

Aucune conformité juridique n'est revendiquée sans preuve ; les obligations de confidentialité sont à valider par les responsables compétents.
EOF
echo "written"