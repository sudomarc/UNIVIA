# UNIVIA â€” Runbook d'application des 42 migrations en attente (2026-12-26/27)

> **Ã‰tat au 2026-12-18** : 42 migrations additives sont dans le repo et
> **non appliquÃ©es en Production**. Rien dans ce document n'autorise leur
> application. L'application exige la dÃ©cision explicite de Patrick
> (section 8), une sauvegarde vÃ©rifiÃ©e et une revue humaine (#130).
> Documents liÃ©s : `PRODUCTION_BACKUP_RESTORE_ROLLBACK.md`,
> `PRODUCTION_DEPLOYMENT_PLAN.md`, `MIGRATION_RECONCILIATION_PLAN.md`,
> `RELEASE_PROCEDURE.md`.

## 1. PÃ©rimÃ¨tre exact

Migrations en attente, dans l'ordre d'application (= ordre des noms de
fichiers, ne pas rÃ©ordonner) :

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
optionnels dormants dÃ©sactivÃ©s par dÃ©faut). Aucune ne supprime de table ni
de colonne. Le code de `main` retombe proprement en
`503 fonctionnalite_non_deployee` tant qu'elles ne sont pas appliquÃ©es :
**ne pas dÃ©ployer le code en Production avant l'application autorisÃ©e de
ces migrations**, et l'application des migrations n'autorise pas Ã  elle
seule un dÃ©ploiement de code.

Hors pÃ©rimÃ¨tre de ce runbook (dÃ©cisions sÃ©parÃ©es) : privatisation du
bucket photos (#162), protection Auth mots de passe compromis (#315),
politiques RLS financiÃ¨res (#304), privilÃ¨ges `authenticated` (#308),
Go/No-Go pilote (#150).

## 2. Preuve prÃ©alable (dÃ©jÃ  obtenue, Ã  refaire avant application)

Le 2026-12-18, sur PostgreSQL Ã©phÃ©mÃ¨re local (PGlite, donnÃ©es fictives,
stubs `auth`/`storage`/rÃ´les) :

- `supabase/schema.sql` + les 100 migrations du repo dans l'ordre :
  **98/100 appliquÃ©es** (harnais reproductible `npm run db:check:ephemeral`,
  PR #507, revÃ©rifiÃ© vert aprÃ¨s les migrations 37 Ã  42). Les 2 Ã©checs sont des objets dÃ©jÃ  prÃ©sents dans le
  snapshot `schema.sql` (policy `users can read own application role`,
  contrainte `teacher_activity_session_check`), pas des dÃ©fauts de chaÃ®ne.
- Collision rÃ©elle trouvÃ©e et corrigÃ©e avant Production : la migration
  #435 rÃ©utilisait `webhook_subscriptions`/`webhook_deliveries` dÃ©jÃ  crÃ©Ã©es
  par `20261207000000` ; tables renommÃ©es `partner_webhook_*` (PR #505).
- Inventaire final : 150 tables publiques, **150 avec RLS**, 174 policies.
- RLS deux tenants fictifs : chaque directeur ne voit que son Ã©tablissement,
  le comptable seul voit les paiements de son tenant, le directeur n'en
  voit aucun, insert croisÃ© refusÃ© par RLS, update croisÃ© = 0 ligne.

Limites de cette preuve : PGlite n'est pas le Supabase Production (stubs
Auth/Storage, pas d'advisors, pas les donnÃ©es rÃ©elles ni les volumes).
Elle prouve l'applicabilitÃ© de la chaÃ®ne et l'isolation reprÃ©sentative,
pas l'absence de risque Production.

## 3. PrÃ©requis avant application

1. DÃ©cision explicite de Patrick (section 8), datÃ©e, pour ce pÃ©rimÃ¨tre.
2. Sauvegarde Production crÃ©Ã©e et **vÃ©rifiÃ©e** selon
   `PRODUCTION_BACKUP_RESTORE_ROLLBACK.md` (backup_id + horodatage notÃ©s).
3. RÃ©conciliation : confirmer quelles migrations sont dÃ©jÃ  appliquÃ©es en
   Production (`supabase_migrations.schema_migrations` ou Ã©quivalent) et
   que les 42 ci-dessus sont bien absentes. Si l'une est dÃ©jÃ  prÃ©sente,
   **arrÃªt** et rÃ©conciliation selon `MIGRATION_RECONCILIATION_PLAN.md`.
4. FenÃªtre calme (pas d'usage Ã©cole en cours), une seule personne exÃ©cute,
   une seconde relit chaque fichier avant exÃ©cution.
5. Comptages de rÃ©fÃ©rence avant : `schools`, `students`, `payments`,
   `attendance`, `school_memberships` (nombres seulement, aucune donnÃ©e
   personnelle exportÃ©e).
6. Advisors Supabase (sÃ©curitÃ© + performance) relevÃ©s avant, pour comparer
   aprÃ¨s (#325).

## 4. Application

1. Appliquer les fichiers **un par un, dans l'ordre du tableau**, via le
   canal validÃ© dans `RELEASE_PROCEDURE.md`. Ne jamais coller les 42 en un
   seul bloc.
2. AprÃ¨s chaque fichier : noter succÃ¨s/Ã©chec, durÃ©e, et vÃ©rifier l'objet
   principal crÃ©Ã© (table/index/policy) par une requÃªte de lecture seule.
3. Au premier Ã©chec : **arrÃªt immÃ©diat** (section 6). Ne pas sauter un
   fichier, ne pas rÃ©ordonner, ne pas Â« corriger en direct Â» en Production.
4. Les modules dormants restent dÃ©sactivÃ©s : ne rien activer pendant cette
   opÃ©ration (parent, multi-campus, bibliothÃ¨que, services campus,
   inventaire, stages/alumni, rÃ©ussite Ã©tudiante, API partenaires).

## 5. VÃ©rifications aprÃ¨s application

1. Les 42 migrations figurent dans l'historique des migrations.
2. Comptages de rÃ©fÃ©rence identiques Ã  l'avant (section 3.5).
3. RLS : aucune table publique sans RLS ; policies prÃ©sentes sur les
   nouvelles tables ; `anon`/`authenticated` sans droit direct sur les
   tables dormantes/partenaires (service_role seul, selon les migrations).
4. Advisors sÃ©curitÃ©/performance relus et comparÃ©s Ã  l'avant ; tout nouvel
   avertissement est consignÃ© sur l'issue concernÃ©e, pas corrigÃ© en direct.
5. Parcours pilote inchangÃ© : connexion, carte QR, scan, prÃ©sence, vue
   direction, avec le compte de dÃ©monstration Ã  donnÃ©es fictives.
6. Commenter le rÃ©sultat (succÃ¨s, durÃ©es, advisors, comptages) sur #130 et
   chaque issue concernÃ©e. Une issue ne ferme que si **tous** ses critÃ¨res
   sont prouvÃ©s, pas sur la seule application de sa migration.

## 6. Conditions d'arrÃªt

ArrÃªter et ne rien appliquer de plus si : sauvegarde non vÃ©rifiÃ©e ;
migration dÃ©jÃ  prÃ©sente ou historique incohÃ©rent ; Ã©chec d'un fichier ;
comptage de rÃ©fÃ©rence diffÃ©rent ; nouvel avertissement advisor critique ;
parcours pilote dÃ©gradÃ© ; doute sur le pÃ©rimÃ¨tre. Consigner l'Ã©tat exact
(dernier fichier appliquÃ©) avant toute reprise.

## 7. Retour arriÃ¨re

Les migrations sont additives : le retour par dÃ©faut est de **laisser les
nouvelles tables dormantes en place** (le code retombe en 503 propre) et de
ne pas dÃ©ployer le code qui les utilise. La restauration complÃ¨te depuis la
sauvegarde (section 3.2) selon `PRODUCTION_BACKUP_RESTORE_ROLLBACK.md` est
rÃ©servÃ©e Ã  une corruption avÃ©rÃ©e des donnÃ©es existantes ; elle exige une
nouvelle dÃ©cision explicite de Patrick, car elle Ã©crase tout ce qui a Ã©tÃ©
Ã©crit depuis la sauvegarde. Aucun `drop` manuel improvisÃ© en Production.

## 8. DÃ©cision demandÃ©e Ã  Patrick

Texte Ã  valider explicitement, sans raccourci :

> Â« J'autorise l'application en Production des 42 migrations listÃ©es dans
> `docs/PRODUCTION_MIGRATIONS_20261227_RUNBOOK.md`, dans l'ordre, aprÃ¨s
> sauvegarde vÃ©rifiÃ©e, avec arrÃªt au premier Ã©chec. Cela n'autorise ni
> dÃ©ploiement de code, ni activation des modules dormants, ni les chantiers
> #162/#304/#308/#315, qui restent des dÃ©cisions sÃ©parÃ©es. Â»

Sans cette phrase (ou Ã©quivalent sans ambiguÃ¯tÃ©), rien n'est appliquÃ©.

## 9. Suite aprÃ¨s application du 2026-12-18

Les 42 migrations ci-dessus ont Ã©tÃ© appliquÃ©es en Production le
2026-12-18 aprÃ¨s export logique vÃ©rifiÃ© (historique 92, 150 tables
RLS, comptages inchangÃ©s), avec la chaÃ®ne intermÃ©diaire rÃ©conciliÃ©e.

Nouvelles migrations additives en attente, **non appliquÃ©es**,
application uniquement aprÃ¨s autorisation explicite, sauvegarde
vÃ©rifiÃ©e et revue humaine (#130) :

| # | Fichier | Issue |
|---|---|---|
| 43 | `20261228000000_action_requests.sql` | #533 moteur demandes/approbations |
| 44 | `20261228000001_school_announcements.sql` | #534 annonces Direction |
| 45 | `20261228000002_cash_closures.sql` | #536 clÃ´ture de journÃ©e comptable |
| 46 | `20261228000003_course_homework.sql` | #537 devoirs enseignant |

