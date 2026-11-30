# UNIVIA — Inventaire des routes, API, tables et flux (Issue #154)

Date de génération : 2026-11-30

---

## 1. API Routes (web) - 58 endpoints

| Méthode | Chemin | Fichier | Description | Auth | Tenant | Rôle | État |
|---------|--------|---------|-------------|------|--------|------|------|
| GET | /api/activity | src/app/api/activity/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| GET | /api/admin/audit | src/app/api/admin/audit/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| GET | /api/admin/system | src/app/api/admin/system/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| POST | /api/admin/users/{id}/reset | src/app/api/admin/users/[id]/reset/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| PATCH | /api/admin/users/{id} | src/app/api/admin/users/[id]/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| GET, POST | /api/admin/users | src/app/api/admin/users/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| PATCH | /api/attendance/{id} | src/app/api/attendance/[id]/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| GET, POST | /api/attendance | src/app/api/attendance/route.ts |  | Admin (session) | Partiel (demo) | Admin | ✅ Implémenté |
| POST | /api/auth/complete | src/app/api/auth/complete/route.ts |  | Session + tenant | Non | — | ✅ Implémenté |
| GET | /api/auth/context | src/app/api/auth/context/route.ts |  | Session + tenant | Non | — | ✅ Implémenté |
| POST | /api/auth/login | src/app/api/auth/login/route.ts |  | Session + tenant | Non | — | ✅ Implémenté |
| POST | /api/auth/logout | src/app/api/auth/logout/route.ts |  | — | Non | — | ✅ Implémenté |
| POST | /api/auth/password | src/app/api/auth/password/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| GET | /api/auth/session | src/app/api/auth/session/route.ts |  | Session + tenant | Non | — | ✅ Implémenté |
| GET | /api/cartes/qr | src/app/api/cartes/qr/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| POST | /api/comptabilite/depense | src/app/api/comptabilite/depense/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| GET | /api/comptabilite/export | src/app/api/comptabilite/export/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| GET | /api/comptabilite | src/app/api/comptabilite/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| PATCH, DELETE | /api/courses/{id} | src/app/api/courses/[id]/route.ts |  | Admin (session) | Partiel (demo) | Admin | ✅ Implémenté |
| GET, POST | /api/courses | src/app/api/courses/route.ts |  | Admin (session) | Partiel (demo) | Admin | ✅ Implémenté |
| GET | /api/dashboard/export | src/app/api/dashboard/export/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| GET | /api/dashboard | src/app/api/dashboard/route.ts |  | Admin (session) | Partiel (demo) | Admin | ✅ Implémenté |
| PATCH | /api/platform/accounts/{userId} | src/app/api/platform/accounts/[userId]/route.ts |  | Session + tenant | Non | — | ✅ Implémenté |
| GET | /api/platform/accounts | src/app/api/platform/accounts/route.ts |  | Session + tenant | Non | — | ✅ Implémenté |
| GET, POST | /api/platform/schools | src/app/api/platform/schools/route.ts |  | Session + tenant | Partiel (demo) | — | ✅ Implémenté |
| GET | /api/scan/context | src/app/api/scan/context/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| POST | /api/scan | src/app/api/scan/route.ts |  | Admin (session) | Partiel (demo) | Admin | ✅ Implémenté |
| POST | /api/schools/{slug}/accounting/expenses | src/app/api/schools/[slug]/accounting/expenses/route.ts |  | Session + tenant | Oui (slug) | Matrice de capacités | ✅ Implémenté |
| GET | /api/schools/{slug}/accounting/lookup | src/app/api/schools/[slug]/accounting/lookup/route.ts |  | Session + tenant | Oui (slug) | Matrice de capacités | ✅ Implémenté |
| POST | /api/schools/{slug}/accounting/payments | src/app/api/schools/[slug]/accounting/payments/route.ts |  | Session + tenant | Oui (slug) | Matrice de capacités | ✅ Implémenté |
| GET | /api/schools/{slug}/accounting | src/app/api/schools/[slug]/accounting/route.ts |  | Session + tenant | Oui (slug) | Matrice de capacités | ✅ Implémenté |
| GET, POST | /api/schools/{slug}/attendance | src/app/api/schools/[slug]/attendance/route.ts |  | Session + tenant | Oui (slug) | Matrice de capacités | ✅ Implémenté |
| GET | /api/schools/{slug}/cards/qr | src/app/api/schools/[slug]/cards/qr/route.ts |  | Session + tenant | Oui (slug) | Matrice de capacités | ✅ Implémenté |
| GET, POST | /api/schools/{slug}/classes | src/app/api/schools/[slug]/classes/route.ts |  | Session + tenant | Oui (slug) | Matrice de capacités | ✅ Implémenté |
| GET, POST | /api/schools/{slug}/courses | src/app/api/schools/[slug]/courses/route.ts |  | Session + tenant | Oui (slug) | Matrice de capacités | ✅ Implémenté |
| PATCH | /api/schools/{slug}/members/{userId} | src/app/api/schools/[slug]/members/[userId]/route.ts |  | Session + tenant | Oui (slug) | — | ✅ Implémenté |
| GET, POST | /api/schools/{slug}/members | src/app/api/schools/[slug]/members/route.ts |  | Session + tenant | Oui (slug) | — | ✅ Implémenté |
| GET | /api/schools/{slug}/overview | src/app/api/schools/[slug]/overview/route.ts |  | Session + tenant | Oui (slug) | Matrice de capacités | ✅ Implémenté |
| GET | /api/schools/{slug}/scan/context | src/app/api/schools/[slug]/scan/context/route.ts |  | Session + tenant | Oui (slug) | — | ✅ Implémenté |
| GET | /api/schools/{slug}/scan/dashboard | src/app/api/schools/[slug]/scan/dashboard/route.ts |  | Session + tenant | Oui (slug) | — | ✅ Implémenté |
| POST | /api/schools/{slug}/scan | src/app/api/schools/[slug]/scan/route.ts |  | Session + tenant | Oui (slug) | — | ✅ Implémenté |
| GET, POST | /api/schools/{slug}/school-life/fees | src/app/api/schools/[slug]/school-life/fees/route.ts |  | Session + tenant | Oui (slug) | Matrice de capacités | ✅ Implémenté |
| GET | /api/schools/{slug}/school-life | src/app/api/schools/[slug]/school-life/route.ts |  | Session + tenant | Oui (slug) | Matrice de capacités | ✅ Implémenté |
| GET, POST | /api/schools/{slug}/students | src/app/api/schools/[slug]/students/route.ts |  | Session + tenant | Oui (slug) | Matrice de capacités | ✅ Implémenté |
| GET, POST | /api/schools/{slug}/teachers | src/app/api/schools/[slug]/teachers/route.ts |  | Session + tenant | Oui (slug) | — | ✅ Implémenté |
| GET | /api/scolarite/export | src/app/api/scolarite/export/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| GET, POST | /api/scolarite/frais | src/app/api/scolarite/frais/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| POST | /api/scolarite/reglement | src/app/api/scolarite/reglement/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| GET | /api/scolarite/reglements | src/app/api/scolarite/reglements/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| GET | /api/scolarite | src/app/api/scolarite/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| PATCH, DELETE | /api/students/{id} | src/app/api/students/[id]/route.ts |  | Admin (session) | Partiel (demo) | Admin | ✅ Implémenté |
| POST | /api/students/import | src/app/api/students/import/route.ts |  | Admin (session) | Partiel (demo) | Admin | ✅ Implémenté |
| GET, POST | /api/students | src/app/api/students/route.ts |  | Admin (session) | Partiel (demo) | Admin | ✅ Implémenté |
| GET, POST | /api/teachers/{id}/activities | src/app/api/teachers/[id]/activities/route.ts |  | Admin (session) | Partiel (demo) | Admin | ✅ Implémenté |
| PATCH | /api/teachers/{id} | src/app/api/teachers/[id]/route.ts |  | Admin (session) | Partiel (demo) | Admin | ✅ Implémenté |
| PATCH | /api/teachers/activities/{id} | src/app/api/teachers/activities/[id]/route.ts |  | Admin (session) | Non | Admin | ✅ Implémenté |
| GET, POST | /api/teachers/payroll | src/app/api/teachers/payroll/route.ts |  | Admin (session) | Partiel (demo) | Admin | ✅ Implémenté |
| GET, POST | /api/teachers | src/app/api/teachers/route.ts |  | Admin (session) | Partiel (demo) | Admin | ✅ Implémenté |

## 2. Pages Web (App Router) - 19 pages

| Chemin | Fichier | Description | État |
|--------|---------|-------------|------|
| /{slug}/accounting | src/app/[slug]/accounting/page.tsx |  | ✅ Rendu |
| /{slug}/attendance | src/app/[slug]/attendance/page.tsx |  | ✅ Rendu |
| /{slug}/classes | src/app/[slug]/classes/page.tsx |  | ✅ Rendu |
| /{slug}/dashboard | src/app/[slug]/dashboard/page.tsx |  | ✅ Rendu |
| /{slug} | src/app/[slug]/page.tsx |  | ✅ Rendu |
| /{slug}/qr-cards | src/app/[slug]/qr-cards/page.tsx |  | ✅ Rendu |
| /{slug}/reports | src/app/[slug]/reports/page.tsx |  | ✅ Rendu |
| /{slug}/school-life | src/app/[slug]/school-life/page.tsx |  | ✅ Rendu |
| /{slug}/settings | src/app/[slug]/settings/page.tsx |  | ✅ Rendu |
| /{slug}/students | src/app/[slug]/students/page.tsx |  | ✅ Rendu |
| /{slug}/team | src/app/[slug]/team/page.tsx |  | ✅ Rendu |
| /auth/complete | src/app/auth/complete/page.tsx |  | ✅ Rendu |
| /dashboard | src/app/dashboard/page.tsx |  | ✅ Rendu |
| /login | src/app/login/page.tsx |  | ✅ Rendu |
|  | src/app/page.tsx |  | ✅ Rendu |
| /platform/accounts | src/app/platform/accounts/page.tsx |  | ✅ Rendu |
| /platform/activity | src/app/platform/activity/page.tsx |  | ✅ Rendu |
| /platform/establishments | src/app/platform/establishments/page.tsx |  | ✅ Rendu |
| /platform/schools | src/app/platform/schools/page.tsx |  | ✅ Rendu |

## 3. Composants UI - 31 composants

| Fichier | Type | État |
|---------|------|------|
| src/components/dashboard/DashboardClient.tsx | React | ✅ |
| src/components/dashboard/FinancialWorkspaces.tsx | React | ⚠️ |
| src/components/dashboard/ManagementViews.tsx | React | ⚠️ |
| src/components/dashboard/Shell.tsx | React | ✅ |
| src/components/dashboard/TeachersManager.tsx | React | ✅ |
| src/components/landing/Applications.tsx | React | ✅ |
| src/components/landing/CTA.tsx | React | ✅ |
| src/components/landing/Connectivity.tsx | React | ✅ |
| src/components/landing/FAQ.tsx | React | ✅ |
| src/components/landing/Features.tsx | React | ✅ |
| src/components/landing/Footer.tsx | React | ✅ |
| src/components/landing/Header.tsx | React | ✅ |
| src/components/landing/Hero.tsx | React | ✅ |
| src/components/landing/HowItWorks.tsx | React | ✅ |
| src/components/landing/Security.tsx | React | ✅ |
| src/components/landing/TargetAudience.tsx | React | ✅ |
| src/components/landing/VideoSection.tsx | React | ✅ |
| src/components/platform/PlatformAccountsManager.tsx | React | ⚠️ |
| src/components/platform/PlatformActivityManager.tsx | React | ✅ |
| src/components/platform/PlatformEstablishmentsManager.tsx | React | ⚠️ |
| src/components/platform/PlatformShell.tsx | React | ✅ |
| src/components/schools/AcademicStructureManager.tsx | React | ⚠️ |
| src/components/schools/AccountingWorkspace.tsx | React | ⚠️ |
| src/components/schools/AttendanceWorkspace.tsx | React | ✅ |
| src/components/schools/FeeManager.tsx | React | ⚠️ |
| src/components/schools/QrCardsWorkspace.tsx | React | ✅ |
| src/components/schools/SchoolCreateForm.tsx | React | ⚠️ |
| src/components/schools/SchoolModulePlaceholder.tsx | React | ✅ |
| src/components/schools/SchoolShell.tsx | React | ✅ |
| src/components/schools/StudentManager.tsx | React | ⚠️ |
| src/components/schools/TeamManager.tsx | React | ✅ |

## 4. Logique métier (src/lib) - 23 fichiers

| Fichier | Responsabilité | Tests | État |
|---------|----------------|-------|------|
| src/lib/absences.ts | Logique absences & statuts présence | ✅ | ✅ |
| src/lib/account-access.ts | Résolution compte signé (dev/admin/school) | ❌ | ✅ |
| src/lib/auth.ts | Helpers auth Supabase (cookies, session) | ✅ | ✅ |
| src/lib/comptabilite.ts | Grand livre, dépenses, recettes, exports | ✅ | ✅ |
| src/lib/course-conflicts.ts | Détection conflits horaires | ✅ | ✅ |
| src/lib/csv.ts | Échappement CSV RFC 4180 | ✅ | ✅ |
| src/lib/dashboard-navigation.ts | Navigation dashboard, vues, filtres | ✅ | ✅ |
| src/lib/dashboard.ts | Calculs purs dashboard (jour, cours, planning) | ✅ | ✅ |
| src/lib/paged-financial-totals.ts | Somme montants par pagination | ✅ | ✅ |
| src/lib/platform-account-validation.ts | Validation noms comptes plateforme | ✅ | ✅ |
| src/lib/rate-limit.ts | Limitation débit IP | ✅ | ✅ |
| src/lib/redirect.ts | Redirections sûres (anti open-redirect) | ✅ | ✅ |
| src/lib/scan.ts | Logique pointage QR | ❌ | ✅ |
| src/lib/school-access.ts | Résolution accès par slug établissement | ❌ | ✅ |
| src/lib/school-navigation.ts | Navigation spécifique aux écoles | ✅ | ✅ |
| src/lib/school-permissions.ts | Matrice capacités par rôle école | ✅ | ✅ |
| src/lib/scolarite.ts | Frais, règlements, soldes, statuts | ✅ | ✅ |
| src/lib/student-photo-compat.ts | Compatibilité colonne photo_url | ✅ | ✅ |
| src/lib/student-photo-url.ts | Construction URLs photos | ✅ | ✅ |
| src/lib/supabase-admin.ts | Client Supabase service-role | ❌ | ✅ |
| src/lib/teacher-payroll.ts | Paie enseignants | ✅ | ✅ |
| src/lib/time.ts | Instants scolaires Conakry (GMT+0) | ❌ | ✅ |
| src/lib/validation.ts | Validation emails, textes | ❌ | ✅ |

## 5. Migrations Supabase - 15 migrations

| Fichier | Description | Tables concernées | État |
|---------|-------------|-------------------|------|
| 2026-11-15_classes_niveaux_option_departement.sql | VerifyCheck — migration schéma v2 | — | 📝 À réconcilier |
| 2026-11-16_depenses.sql | UNIVIA — schéma historique des dépenses | expenses | 📝 À réconcilier |
| 2026-11-16_frais_scolarite.sql | UNIVIA — schéma historique des frais | fees, payments | 📝 À réconcilier |
| 2026-11-24_student_photo_url.sql | Add photo_url column to students | — | 📝 À réconcilier |
| 2026-11-24_student_photos_storage.sql | Create Supabase Storage bucket for student photos | — | 📝 À réconcilier |
| 20261124133350_restore_student_profile_demo_photos.sql |  | — | 📝 À réconcilier |
| 20261124134547_use_public_student_photo_assets.sql |  | — | 📝 À réconcilier |
| 20261125020535_academic_management_dev_roles.sql | Academic management, operational roles, fixtures | app_user_roles, audit_logs | 📝 À réconcilier |
| 20261128221000_teacher_management.sql |  | teachers, teacher_activities, teacher_payrolls | 📝 À réconcilier |
| 20261129003915_20261128233000_multi_school_foundation.sql | UNIVIA multi-school foundation + demo school | schools, school_memberships | 📝 À réconcilier |
| 20261129003920_20261128235000_school_roles_storage.sql | Role-based school authorization & private storage | — | 📝 À réconcilier |
| 20261129003924_20261128235900_school_role_scope_hardening.sql | Hardening: prevent cross-class attendance references | — | 📝 À réconcilier |
| 20261129003929_20261128235930_school_schedule_conflict_scope.sql | Scope recurring course conflict detection | — | 📝 À réconcilier |
| 20261129003933_20261129001000_harden_legacy_upsert_search_path.sql | Security hardening for legacy import/upsert RPCs | — | 📝 À réconcilier |
| 20261130010500_restrict_public_table_acl_defaults.sql | Restrict direct client-role table grants | — | 📝 À réconcilier |

## 6. Mobile (Expo) - 12 fichiers

| Fichier | Type | État |
|---------|------|------|
| mobile/src/lib/config.ts | Lib/Config | ✅ |
| mobile/src/lib/configStore.ts | Lib/Config | ✅ |
| mobile/src/lib/courseSchedule.ts | Lib/Config | ✅ |
| mobile/src/lib/queue.ts | Offline queue (IndexedDB via AsyncStorage) | ✅ |
| mobile/src/lib/scanStatus.ts | Scan status types | ✅ |
| mobile/src/lib/tenantRouting.ts | School-scoped API paths | ✅ |
| mobile/src/screens/AccueilScreen.tsx | Screen | ✅ |
| mobile/src/screens/HistoriqueScreen.tsx | Screen | ⚠️ |
| mobile/src/screens/LoginScreen.tsx | Screen | ⚠️ |
| mobile/src/screens/ScannerScreen.tsx | Screen | ✅ |
| mobile/src/services/api.ts | Service (tenant-scoped endpoints) | ✅ |
| mobile/src/services/auth.ts | Service (Supabase auth + token refresh) | ✅ |

## 7. Tests - 25 suites, 160 tests passent

| Fichier | Couverture | État |
|---------|------------|------|
| tests/absences.test.ts | 20 tests | ✅ |
| tests/account-home.test.ts | 5 tests | ✅ |
| tests/auth.test.ts | 4 tests | ✅ |
| tests/comptabilite.test.ts | 9 tests | ✅ |
| tests/course-conflicts.test.ts | 8 tests | ✅ |
| tests/csv.test.ts | 10 tests | ✅ |
| tests/dashboard-navigation.test.ts | 4 tests | ✅ |
| tests/dashboard.test.ts | 18 tests | ✅ |
| tests/email-validation.test.ts | 3 tests | ✅ |
| tests/paged-financial-totals.test.ts | 5 tests | ✅ |
| tests/platform-account-validation.test.ts | 2 tests | ✅ |
| tests/postgres-table-privileges.test.ts | 4 tests | ✅ |
| tests/rate-limit.test.ts | 6 tests | ✅ |
| tests/redirect.test.ts | 6 tests | ✅ |
| tests/scan-select.test.ts | 9 tests | ✅ |
| tests/school-navigation.test.ts | 3 tests | ✅ |
| tests/school-permissions.test.ts | 5 tests | ✅ |
| tests/school-time.test.ts | 5 tests | ✅ |
| tests/scolarite.test.ts | 15 tests | ✅ |
| tests/security-headers.test.ts | 1 tests | ✅ |
| tests/seo-indexing.test.ts | 4 tests | ✅ |
| tests/student-photo-compat.test.ts | 3 tests | ✅ |
| tests/student-photo-url.test.ts | 4 tests | ✅ |
| tests/teacher-payroll.test.ts | 3 tests | ✅ |
| tests/tenant-scan.test.ts | 4 tests | ✅ |

## 8. PWA Scanner (public/scanner) - 9 fichiers

| Fichier | Taille | Description |
|---------|--------|-------------|
| public/scanner/app.js | 24 KB | Logique principale scanner PWA |
| public/scanner/index.html | 7 KB | Point d'entrée PWA |
| public/scanner/lib/api.js | 12 KB | Appels API backend |
| public/scanner/lib/feedback.js | 2 KB | Feedback visuel/sonore |
| public/scanner/lib/qr.js | 8 KB | Intégration html5-qrcode |
| public/scanner/manifest.webmanifest | 618 B | Manifest PWA |
| public/scanner/service-worker.js | 3 KB | Service Worker hors ligne |
| public/scanner/styles.css | 13 KB | Styles scanner |
| public/scanner/vendor/html5-qrcode.min.js | 375 KB | Librairie QR code |

## 9. Configuration & CI

| Fichier | État |
|---------|------|
| package.json | ✅ |
| eslint.config.mjs | ✅ |
| tsconfig.json | ✅ |
| next.config.mjs | ✅ |
| vercel.json | ✅ |
| mobile/package.json | ✅ |
| .github/workflows/ci.yml | ✅ |
| .github/workflows/build-apk.yml | ✅ |

---

## Résumé par catégorie

| Catégorie | Nombre | État global |
|-----------|--------|-------------|
| API Routes | 58 | ✅ Implémentées |
| Pages Web | 19 | ✅ Rendu (protégées par middleware) |
| Composants UI | 31 | ✅ |
| Logique métier (lib) | 23 | ✅ Tests unitaires (certains sans tests dédiés) |
| Migrations SQL | 15 | 📝 À réconcilier avec Production |
| Mobile (Expo) | 12 | ✅ Tenant routing implémenté |
| Tests unitaires | 25 suites, 160 tests | ✅ Tous passent |
| PWA Scanner | 9 fichiers | ✅ |
| CI/CD | 2 workflows | ✅ |

---

## Analyse des deux générations d'API

### Génération 1 : API historiques (non-tenant-scoped)
Chemin : `/api/*` (sauf `/api/schools/*`)
- Authentification : Session cookie (Admin) ou dev
- Tenant : `is_demo` flag uniquement
- Rôles : Admin / DEV via `app_metadata`
- État : **À migrer vers tenant-scoped** ou déprécier

Exemples :
- `/api/attendance` → remplacé par `/api/schools/{slug}/attendance`
- `/api/courses` → remplacé par `/api/schools/{slug}/courses`
- `/api/students` → remplacé par `/api/schools/{slug}/students`
- `/api/teachers` → remplacé par `/api/schools/{slug}/teachers`
- `/api/scolarite` → remplacé par `/api/schools/{slug}/school-life/fees`
- `/api/comptabilite` → remplacé par `/api/schools/{slug}/accounting`

### Génération 2 : API tenant-scoped (nouvelles)
Chemin : `/api/schools/{slug}/*`
- Authentification : Session cookie + validation `school_memberships`
- Tenant : Validé via `resolveSchoolAccess` (slug + membership actif)
- Rôles : Matrice de capacités (`director`, `admin`, `accountant`, `registrar`, `teacher`, `dev`)
- État : **Actuelles et recommandées**

---

## Clients des API

| Client | API utilisées | État |
|--------|---------------|------|
| Dashboard web (Admin/DEV) | `/api/dashboard`, `/api/attendance`, `/api/courses`, `/api/students`, `/api/scolarite`, `/api/comptabilite` | Génération 1 (legacy) |
| Pages école (`/{slug}/*`) | `/api/schools/{slug}/*` | Génération 2 |
| Platform Super Admin | `/api/platform/*` | Génération 2 (spéciale) |
| Mobile Expo | `/api/schools/{slug}/scan/*`, `/api/schools/{slug}/scan/context` | Génération 2 + tenantRouting |
| PWA Scanner | `/api/scan/context`, `/api/scan` | Génération 1 (legacy) — **À migrer** |

---

## Éléments non vérifiés / placeholders

1. **Landing page** : Composants dans `src/components/landing/` non intégrés dans `page.tsx`
2. **VideoSection.tsx** : Placeholder pour démonstration vidéo
3. **SchoolModulePlaceholder.tsx** : Écran placeholder pour modules non implémentés
4. **HistoriqueScreen.tsx (mobile)** : Placeholder
5. **LoginScreen.tsx (mobile)** : Placeholder partiel
6. **Migrations 1-7** : Migrations historiques (photo_url, classes) non intégrées à l'historique multi-écoles
7. **API legacy** : 23 endpoints non-tenant-scoped encore actifs

---

## Recommandations

1. **Priorité 1** : Migrer PWA Scanner vers `/api/schools/{slug}/scan/*` (Issue #215)
2. **Priorité 2** : Déprécier API legacy non-tenant-scoped après migration UI
3. **Priorité 3** : Reconcilier historique migrations avec Production (Issue #157)
4. **Priorité 4** : Compléter LMD (Issues #166-173)
5. **Priorité 5** : Documenter sauvegarde/restauration (Issue #165)