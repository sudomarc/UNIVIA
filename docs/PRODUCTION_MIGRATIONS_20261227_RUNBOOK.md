# UNIVIA — Runbook d'application des 42 migrations en attente (2026-12-26/27)

> **État au 2026-12-18** : 42 migrations additives sont dans le repo et
> **non appliquées en Production**. Rien dans ce document n'autorise leur
> application. L'application exige la décision explicite de Patrick
> (section 8), une sauvegarde vérifiée et une revue humaine (#130).
> Documents liés : `PRODUCTION_BACKUP_RESTORE_ROLLBACK.md`,
> `PRODUCTION_DEPLOYMENT_PLAN.md`, `MIGRATION_RECONCILIATION_PLAN.md`,
> `RELEASE_PROCEDURE.md`.

## 1. Périmètre exact

Migrations en attente, dans l'ordre d'application (= ordre des noms de
fichiers, ne pas réordonner) :

| # | Fichier | Issue |
|---|---|---|
| 1 | `20261226000000_fk_covering_indexes.sql` | #325 |
| 2 | `20261226000001_attendance_agent_assignments.sql` | #458 |
| 3 | `20261227000000_payment_validation.sql` | #302 |
| 4 | `20261227000001_student_credit_ledger.sql` | #303 |
| 5 | `20261227000002_fee_schedules.sql` | #312 |
| 6 | `20261227000003_payment_methods_installments.sql` | #313 |
| 7 | `20261227000004_scholarships_direction.sql` | #314 |
| 8 | `20261227000005_admissions_notification_dedupe.sql` | #320 |
| 9 | `20261227000006_official_documents.sql` | #386 |
| 10 | `20261227000007_overdue_alerts.sql` | #316 |
| 11 | `20261227000008_enrollment_lifecycle.sql` | #171 |
| 12 | `20261227000009_admission_program_publication.sql` | #174 |
| 13 | `20261227000010_application_document_access_events.sql` | #175 |
| 14 | `20261227000011_teaching_assignment_periods.sql` | #182 |
| 15 | `20261227000012_grade_states_and_events.sql` | #185 |
| 16 | `20261227000013_result_deliberation.sql` | #187 |
| 17 | `20261227000014_progression_decisions.sql` | #189 |
| 18 | `20261227000015_student_portal_links.sql` | #203 |
| 19 | `20261227000016_guardian_links.sql` | #204 |
| 20 | `20261227000017_plan_catalog_versions.sql` | #208 |
| 21 | `20261227000018_subscription_lifecycle.sql` | #210 |
| 22 | `20261227000019_quota_policies.sql` | #211 |
| 23 | `20261227000020_saas_billing.sql` | #212 |
| 24 | `20261227000021_provisioning_runs.sql` | #213 |
| 25 | `20261227000022_business_notification_outbox.sql` | #221 |
| 26 | `20261227000023_lesson_logs.sql` | #433 |
| 27 | `20261227000024_report_export_journal.sql` | #434 |
| 28 | `20261227000025_partner_api_webhooks.sql` | #435 |
| 29 | `20261227000026_hr_contracts_payroll.sql` | #436 |
| 30 | `20261227000027_multi_campus_dormant.sql` | #437 |
| 31 | `20261227000028_import_batches.sql` | #438 |
| 32 | `20261227000029_library_dormant.sql` | #439 |
| 33 | `20261227000030_campus_services_dormant.sql` | #440 |
| 34 | `20261227000031_inventory_dormant.sql` | #441 |
| 35 | `20261227000032_career_alumni_dormant.sql` | #442 |
| 36 | `20261227000033_student_success_dormant.sql` | #460 |
| 37 | `20261227000034_admission_catalogue_admin.sql` | #174 |
| 38 | `20261227000035_fee_obligation_generation.sql` | #312 |
| 39 | `20261227000036_scholarship_documents.sql` | #314 |
| 40 | `20261227000037_teaching_sessions.sql` | #182 |
| 41 | `20261227000038_subscription_expired_status.sql` | #210 |
| 42 | `20261227000039_teaching_session_recurrence.sql` | #182 |

Toutes sont additives (nouvelles tables/colonnes/index/policies, modules
optionnels dormants désactivés par défaut). Aucune ne supprime de table ni
de colonne. Le code de `main` retombe proprement en
`503 fonctionnalite_non_deployee` tant qu'elles ne sont pas appliquées :
**ne pas déployer le code en Production avant l'application autorisée de
ces migrations**, et l'application des migrations n'autorise pas à elle
seule un déploiement de code.

Hors périmètre de ce runbook (décisions séparées) : privatisation du
bucket photos (#162), protection Auth mots de passe compromis (#315),
politiques RLS financières (#304), privilèges `authenticated` (#308),
Go/No-Go pilote (#150).

## 2. Preuve préalable (déjà obtenue, à refaire avant application)

Le 2026-12-18, sur PostgreSQL éphémère local (PGlite, données fictives,
stubs `auth`/`storage`/rôles) :

- `supabase/schema.sql` + les 100 migrations du repo dans l'ordre :
  **98/100 appliquées** (harnais reproductible `npm run db:check:ephemeral`,
  PR #507, revérifié vert après les migrations 37 à 42). Les 2 échecs sont des objets déjà présents dans le
  snapshot `schema.sql` (policy `users can read own application role`,
  contrainte `teacher_activity_session_check`), pas des défauts de chaîne.
- Collision réelle trouvée et corrigée avant Production : la migration
  #435 réutilisait `webhook_subscriptions`/`webhook_deliveries` déjà créées
  par `20261207000000` ; tables renommées `partner_webhook_*` (PR #505).
- Inventaire final : 150 tables publiques, **150 avec RLS**, 174 policies.
- RLS deux tenants fictifs : chaque directeur ne voit que son établissement,
  le comptable seul voit les paiements de son tenant, le directeur n'en
  voit aucun, insert croisé refusé par RLS, update croisé = 0 ligne.

Limites de cette preuve : PGlite n'est pas le Supabase Production (stubs
Auth/Storage, pas d'advisors, pas les données réelles ni les volumes).
Elle prouve l'applicabilité de la chaîne et l'isolation représentative,
pas l'absence de risque Production.

## 3. Prérequis avant application

1. Décision explicite de Patrick (section 8), datée, pour ce périmètre.
2. Sauvegarde Production créée et **vérifiée** selon
   `PRODUCTION_BACKUP_RESTORE_ROLLBACK.md` (backup_id + horodatage notés).
3. Réconciliation : confirmer quelles migrations sont déjà appliquées en
   Production (`supabase_migrations.schema_migrations` ou équivalent) et
   que les 42 ci-dessus sont bien absentes. Si l'une est déjà présente,
   **arrêt** et réconciliation selon `MIGRATION_RECONCILIATION_PLAN.md`.
4. Fenêtre calme (pas d'usage école en cours), une seule personne exécute,
   une seconde relit chaque fichier avant exécution.
5. Comptages de référence avant : `schools`, `students`, `payments`,
   `attendance`, `school_memberships` (nombres seulement, aucune donnée
   personnelle exportée).
6. Advisors Supabase (sécurité + performance) relevés avant, pour comparer
   après (#325).

## 4. Application

1. Appliquer les fichiers **un par un, dans l'ordre du tableau**, via le
   canal validé dans `RELEASE_PROCEDURE.md`. Ne jamais coller les 42 en un
   seul bloc.
2. Après chaque fichier : noter succès/échec, durée, et vérifier l'objet
   principal créé (table/index/policy) par une requête de lecture seule.
3. Au premier échec : **arrêt immédiat** (section 6). Ne pas sauter un
   fichier, ne pas réordonner, ne pas « corriger en direct » en Production.
4. Les modules dormants restent désactivés : ne rien activer pendant cette
   opération (parent, multi-campus, bibliothèque, services campus,
   inventaire, stages/alumni, réussite étudiante, API partenaires).

## 5. Vérifications après application

1. Les 42 migrations figurent dans l'historique des migrations.
2. Comptages de référence identiques à l'avant (section 3.5).
3. RLS : aucune table publique sans RLS ; policies présentes sur les
   nouvelles tables ; `anon`/`authenticated` sans droit direct sur les
   tables dormantes/partenaires (service_role seul, selon les migrations).
4. Advisors sécurité/performance relus et comparés à l'avant ; tout nouvel
   avertissement est consigné sur l'issue concernée, pas corrigé en direct.
5. Parcours pilote inchangé : connexion, carte QR, scan, présence, vue
   direction, avec le compte de démonstration à données fictives.
6. Commenter le résultat (succès, durées, advisors, comptages) sur #130 et
   chaque issue concernée. Une issue ne ferme que si **tous** ses critères
   sont prouvés, pas sur la seule application de sa migration.

## 6. Conditions d'arrêt

Arrêter et ne rien appliquer de plus si : sauvegarde non vérifiée ;
migration déjà présente ou historique incohérent ; échec d'un fichier ;
comptage de référence différent ; nouvel avertissement advisor critique ;
parcours pilote dégradé ; doute sur le périmètre. Consigner l'état exact
(dernier fichier appliqué) avant toute reprise.

## 7. Retour arrière

Les migrations sont additives : le retour par défaut est de **laisser les
nouvelles tables dormantes en place** (le code retombe en 503 propre) et de
ne pas déployer le code qui les utilise. La restauration complète depuis la
sauvegarde (section 3.2) selon `PRODUCTION_BACKUP_RESTORE_ROLLBACK.md` est
réservée à une corruption avérée des données existantes ; elle exige une
nouvelle décision explicite de Patrick, car elle écrase tout ce qui a été
écrit depuis la sauvegarde. Aucun `drop` manuel improvisé en Production.

## 8. Décision demandée à Patrick

Texte à valider explicitement, sans raccourci :

> « J'autorise l'application en Production des 42 migrations listées dans
> `docs/PRODUCTION_MIGRATIONS_20261227_RUNBOOK.md`, dans l'ordre, après
> sauvegarde vérifiée, avec arrêt au premier échec. Cela n'autorise ni
> déploiement de code, ni activation des modules dormants, ni les chantiers
> #162/#304/#308/#315, qui restent des décisions séparées. »

Sans cette phrase (ou équivalent sans ambiguïté), rien n'est appliqué.

## 9. Suite après application du 2026-12-18

Les 42 migrations ci-dessus ont été appliquées en Production le
2026-12-18 après export logique vérifié (historique 92, 150 tables
RLS, comptages inchangés), avec la chaîne intermédiaire réconciliée.

Nouvelles migrations additives en attente, **non appliquées**,
application uniquement après autorisation explicite, sauvegarde
vérifiée et revue humaine (#130) :

| # | Fichier | Issue |
|---|---|---|
| 43 | `20261228000000_action_requests.sql` | #533 moteur demandes/approbations |
| 44 | `20261228000001_school_announcements.sql` | #534 annonces Direction |
| 45 | `20261228000002_cash_closures.sql` | #536 clôture de journée comptable |
| 46 | `20261228000003_course_homework.sql` | #537 devoirs enseignant |
