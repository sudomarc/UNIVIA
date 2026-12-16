# Revue de sécurité — périmètre pilote UNIVIA

**Dernière vérification :** 2026-12-16 (UTC)  
**Commit applicatif vérifié :** `11a8aa5682b62e43559dfe1bea2c048b2b7d3280`  
**Statut :** audit statique + CI synthétique + contrôles Supabase Production en lecture seule. Ce document ne constitue ni une UAT ni un Go/No-Go. Aucune mutation Supabase Production n'a été effectuée.

## 0. Résumé des preuves

- CI GitHub du commit `11a8aa5` : [run 49871305553](https://github.com/sudomarc/UNIVIA/actions/runs/49871305553) réussi.
- Web : 478/478 tests ; mobile : 28/28 tests.
- Typecheck web/mobile, lint web/mobile et build web : réussis.
- Jobs PostgreSQL 17 sur bases éphémères synthétiques : réussis.
- **E2E navigateur :** le job « E2E browser smoke » exécute réellement 10 tests Playwright sous Chromium (run PR #451 : [49875373739](https://github.com/sudomarc/UNIVIA/actions/runs/49875373739)). Un test navigateur charge `/demo/dashboard-directeur` avec fixtures locales ; neuf tests vérifient les fixtures synthétiques. Ce smoke test ne couvre pas le cycle QR → scan mobile → présence → dashboard, ni le mode hors ligne.
- Vercel : déploiement Production du même commit en état `READY` ; [health check](https://univiaschool.vercel.app/api/health) vérifié HTTP 200 le 2026-12-16 à 18:30 UTC.
- Supabase Production : vérifications limitées aux métadonnées, politiques, privilèges, buckets et comptages agrégés. Aucune ligne personnelle ni aucun fichier n'a été consulté.

## 1. Authentification et sessions

- Les routes tenant utilisent `resolveSchoolAccess` / `authorizeAcademicRequest` pour résoudre le membership à partir du slug demandé.
- Le Super Admin plateforme est distinct des rôles scolaires (ADR 0001).
- **Supabase Auth Production :** l'advisor signale toujours `auth_leaked_password_protection` — protection contre les mots de passe compromis désactivée. L'activation Dashboard reste soumise à l'autorisation prévue par #315.
- Rate limiting présent sur les routes scan, QR rotation et vérification QR.

## 2. Isolation multi-établissements et RLS

Contrôle Production en lecture seule du 2026-12-16 :

- 14 tables dans le schéma `public` ; RLS activée sur les 14.
- Aucune policy des schémas `public` et `storage` ne référence `private.is_platform_admin()`.
- La définition Production de `private.is_platform_admin()` retourne `false`.
- Cela confirme la suppression du bypass plateforme dans les policies contrôlées, suivie par #309.
- Les policies scolaires consultées utilisent `private.current_school_id()` et les rôles du tenant.

**Limite critique distincte :** l'activation de RLS ne garantit pas à elle seule que chaque rôle a le bon périmètre. Les politiques financières restent trop larges, voir section 4.

## 3. Cartes QR, scan et présence

- Le test `tests/qr-revocation-security.test.ts` contrôle statiquement la rotation, la révocation, le rejet des doublons et le rate limiting.
- Le test `tests/pilot-demo-parcours.test.ts` contrôle statiquement l'existence des routes et leurs gardes tenant.
- Ces assertions ne réalisent pas un scan physique, une synchronisation mobile hors ligne ou une lecture effective de la présence dans le dashboard.
- Le parcours bout-en-bout de #420 n'a pas été exécuté et reste ouvert.

## 4. Finance et privilèges PostgreSQL — blocages Production

Contrôle Production en lecture seule du 2026-12-16 :

- Les policies `payments` autorisent encore `director`, `admin` et `accountant` pour la lecture et la gestion. Le critère de #304 exige que les détails de paiements individuels soient réservés à `accountant`.
- Les policies `expenses` autorisent également `director`, `admin` et `accountant`. Le périmètre des dépenses institutionnelles doit rester une décision séparée ; le bypass plateforme, lui, a disparu.
- Le rôle PostgreSQL `authenticated` conserve les privilèges `TRUNCATE`, `REFERENCES` et `TRIGGER` sur sept tables métier : `attendance`, `classes`, `courses`, `expenses`, `fees`, `payments` et `students` (21 couples table/privilège observés). Aucun privilège `MAINTAIN` n'a été retourné par la vérification actuelle.
- Les migrations correctives ACL et finance existent dans Git et sont exercées en CI PostgreSQL synthétique, mais elles ne figurent pas dans l'historique des migrations Production observé.
- #308 a été réouverte car les privilèges restent présents ; son état de suivi est maintenant cohérent avec le constat Production.

**Conséquence :** ne pas considérer la sécurité financière ou les ACL Production comme corrigées parce que les tests CI passent.

## 5. Storage et photos étudiantes — blocage Production

Lecture seule de `storage.buckets`, `storage.objects` et comptage de `public.students.photo_url` :

| Bucket | État Production | Objets |
|---|---|---:|
| `school-documents` | privé | 0 |
| `students` | **public** | 0 |
| `student-photos` | absent | — |
| `admission-documents` | absent | — |

- 1 404 valeurs non nulles de `students.photo_url` ont été comptées ; les 1 404 suivent le format root-relative `/students/...`.
- Aucun fichier/photo n'a été téléchargé ou inspecté. Ce comptage ne prouve pas où ces chemins sont servis.
- Le bucket privé attendu par le code et les tests CI n'est pas provisionné dans Production au moment de cet audit.
- Le bucket historique `students` reste public, même s'il contient actuellement zéro objet.

Le chantier #162 demeure bloquant avant tout nouvel upload confidentiel. Ne pas modifier les buckets, déplacer des fichiers ou réécrire les références sans autorisation, inventaire, sauvegarde et plan de retour.

## 6. Migrations et schéma Production

- La liste Supabase Production retourne 10 versions de migration.
- Le dépôt contient 53 fichiers SQL horodatés, 5 fichiers SQL historiques au format date simple et `_marker_template.sql` (59 entrées au total).
- Les 10 versions distantes ont un fichier local correspondant ; 43 migrations horodatées du dépôt ne figurent pas dans l'historique distant.
- **Anomalie chronologique :** la version distante `20261221000000` figure déjà dans l'historique alors que la date UTC de la base et de l'audit est le 2026-12-16. Cette divergence de cinq jours doit être expliquée avant toute nouvelle opération de migration.
- Les modules LMD, Admissions, notifications et SaaS ne figurent pas parmi les 14 tables publiques constatées.
- Référence détaillée et preuve : [plan de réconciliation](./MIGRATION_RECONCILIATION_PLAN.md).

## 7. Advisories Supabase

- Sécurité : `auth_leaked_password_protection` — 1 avertissement.
- Performance : `multiple_permissive_policies` — 7 constats de policies permissives multiples sur `classes`, `courses`, `expenses`, `fees`, `payments`, `students` et `teachers`.
- Ces avertissements n'ont pas été modifiés pendant l'audit.

## 8. Risques résiduels et décisions

1. **P0 — Finance :** #304 reste ouverte ; les policies `payments` accordent encore l'accès à Direction/Admin.
2. **P0 — ACL :** #308 doit être réouverte ; les privilèges structurels sont toujours présents en Production.
3. **P0 — Storage :** #162 reste ouverte ; bucket étudiant privé absent, bucket historique public.
4. **P1 — Auth :** #315 reste ouverte ; protection des mots de passe compromis désactivée.
5. **P0 — Migrations :** #130 reste ouverte ; 43 versions horodatées locales absentes de l'historique distant et version distante future à réconcilier.
6. **UAT :** #420 n'a pas été exécutée ; aucun Go/No-Go n'est consigné dans #150.
7. **Confidentialité :** l'inventaire juridique et la validation par les responsables compétents restent à faire. Aucune conformité juridique n'est revendiquée.

## 9. Décision

Cette revue ne constitue pas un Go/No-Go pilote. Les tests CI synthétiques et le health check Production ne remplacent ni la recette métier ni la revue humaine Auth/RLS/Storage.

Aucune mutation Production ne doit être exécutée sans autorisation explicite, sauvegarde vérifiée, plan de retour et revue humaine, conformément à `AGENTS.md` et #130.
