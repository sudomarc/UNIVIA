# UNIVIA — Plan de Déploiement Production et État Actuel

**Date** : 2026-11-30  
**Version** : 1.0  
**Objectif** : Documenter l'état exact du codebase et les étapes précises pour le déploiement Production


> **ARCHIVE HISTORIQUE — NON OPÉRATIONNELLE (2026-11-30).**
> Ce plan contient des états, nombres de tests, hypothèses et commandes devenus obsolètes. Il est conservé uniquement pour son historique. **Ne pas exécuter les commandes SQL, Supabase CLI, migration ou déploiement présentées plus bas.** Les états actuels sont dans `docs/MIGRATION_RECONCILIATION_PLAN.md`, la sécurité dans `docs/SECURITY_REVIEW_PILOT.md` et la release dans `docs/RELEASE_PROCEDURE.md`.


---

## 1. État Actuel du Codebase (Résumé)

### Tests et Qualité
- ✅ **205 tests passent** (unitaires + E2E isolation multi-tenant)
- ✅ **TypeScript** : 0 erreurs
- ✅ **ESLint** : 0 erreurs, 0 warnings
- ✅ **Build Next.js** : Succès
- ✅ **CI** : Parallèle, ~1m13s, tous jobs passent

### Architecture Multi-Tenant Complète
- ✅ RLS policies tenant-scoped sur toutes tables
- ✅ `resolveSchoolAccess` + `resolveSignedInAccount` (single identity)
- ✅ Matrice permissions `roleCanAccess` (6 rôles × 6 capacités)
- ✅ API tenant-scoped `/api/schools/[slug]/*` (35 endpoints)
- ✅ API legacy `/api/*` coexistantes (23 endpoints, à déprécier)
- ✅ Audit logs avec column-level security
- ✅ Bucket privé `student-photos` + URLs signées

### LMD Foundation
- ✅ Tables : `academic_years`, `semesters`, `faculties`, `departments`, `lmd_levels`, `programs`, `curriculum_versions`, `ues`, `ecs`
- ✅ Inscriptions : `administrative_enrollments`, `pedagogical_enrollments`
- ✅ Règles : `academic_rules` par établissement/année
- ✅ API complètes pour toutes entités LMD

---

## 2. Problèmes Restants Bloqués sur Production

### Issue #113 — Financial Migrations Validation & Reactivation
**État** : Bloqué — Requiert exécution migrations sur Supabase Production

**Migrations concernées** (déjà dans codebase, non appliquées sur Production) :
- `supabase/migrations/2026-11-16_frais_scolarite.sql` → tables `fees`, `payments`
- `supabase/migrations/2026-11-16_depenses.sql` → table `expenses`

**Endpoints concernés** :
- `/api/scolarite`, `/api/scolarite/frais`, `/api/scolarite/reglement`, `/api/scolarite/reglements`, `/api/scolarite/export`
- `/api/comptabilite`, `/api/comptabilite/depense`, `/api/comptabilite/export`
- `/api/schools/[slug]/school-life/fees`, `/api/schools/[slug]/accounting/*`

**Dashboard** : Vues `scolarite` et `comptabilite` déjà activées dans `dashboard-navigation.ts`

**Action requise** (sur autorisation Production) :
1. Backup vérifié Supabase Production
2. Appliquer les 2 migrations SQL sur Production
2. Vérifier tables créées : `fees`, `payments`, `expenses`
3. Vérifier RLS policies appliquées
4. Tester endpoints via CI (mock) + tests manuels si possible
5. Confirmer dashboard sections fonctionnent

---

### Issue #130 — Multi-School Controlled Deployment
**État** : Bloqué — Requiert déploiement migrations multi-écoles sur Production

**Migrations concernées** (dans codebase, prêtes pour Production) :
1. `20261125020535_academic_management_dev_roles.sql` — `app_user_roles`, `private.is_operational_user()`, audit triggers
2. `20261128221000_teacher_management.sql` — `teachers`, `teacher_activities`, `teacher_payrolls`
3. `20261129003915_20261128233000_multi_school_foundation.sql` — `schools`, `school_memberships`, assignation données legacy
4. `20261129003920_20261128235000_school_roles_storage.sql` — RLS par rôle, bucket `school-documents`
5. `20261129003924_20261128235900_school_role_scope_hardening.sql` — Cross-class attendance constraints
6. `20261129003929_20261128235930_school_schedule_conflict_scope.sql` — Conflict scope per school
7. `20261129003933_20261129001000_harden_legacy_upsert_search_path.sql` — Search path hardening
8. `20261130010500_restrict_public_table_acl_defaults.sql` — Revoke TRUNCATE on authenticated

**Données de démo** (dans migration foundation) :
- École "Institut Horizon de Conakry" (is_demo=true)
- 8 classes, 12 profs, 120 élèves, 8 cours, frais, paiements, dépenses fictives

**Action requise** (Plan détaillé dans `docs/PRODUCTION_BACKUP_RESTORE_ROLLBACK.md`) :
1. **Pré-requis** :
   - Backup complet Supabase Production vérifié
   - Revue humaine de toutes les 8 migrations + data demo
   - Autorisation explicite mainteneur
2. **Exécution** (dans transaction ou séquentiel) :
   - Appliquer migrations 1-8 dans l'ordre
   - Vérifier chaque étape (tables, FK, RLS, indexes)
3. **Validation post-déploiement** :
   - Vérifier tables créées
   - Tester isolation multi-tenant (API `/api/schools/[slug]/*`)
   - Tester authentification multi-écoles
   - Valider bucket `school-documents` + policies
   - Tester données démo accessibles (is_demo=true)

---

### Issue #156 — Single Supabase Project (Already Enforced)
**État** : ✅ **Documenté et Appliqué**

**Preuves dans le codebase** :
- `AGENTS.md` : "Supabase Production est l'unique environnement Supabase distant autorisé"
- `docs/PRODUCTION_BACKUP_RESTORE_ROLLBACK.md` : Procédure sans staging
- `docs/PRIVACY_COMPLIANCE.md` : Un seul projet Supabase (Francfort/US)
- CI n'utilise que placeholders, pas de vrai Supabase

**Aucune action requise** — Principe déjà appliqué.

---

### Issue #157 — Migration History Reconciliation
**État** : Bloqué — Requiert lecture seule Supabase Production

**Problème** : L'historique des migrations Supabase Production ne correspond pas aux fichiers locaux :
- Migrations locales : 15 fichiers dans `supabase/migrations/`
- Production : 8 entrées dans historique (selon inventaire #113)
- Tables `fees`, `payments`, `expenses` existent déjà sur Production mais sans entrée d'historique

**Action requise** (Lecture seule autorisée) :
1. `supabase migration list --project-ref <PROD_REF>` — Lister historique distant
2. `supabase db dump --schema-only --project-ref <PROD_REF>` — Comparer schéma
3. Identifier écarts exacts :
   - Migrations manquantes dans l'historique
   - Migrations appliquées mais pas dans fichiers locaux
   - Schéma drift (colonnes, indexes, FK manquantes)
4. Plan de réconciliation :
   - Option A : Marquer migrations comme appliquées (si schéma identique)
   - Option B : Créer migration de réconciliation (si drift mineur)
   - Option C : Recréer historique propre (si drift majeur - risqué)

**Note** : Ne PAS appliquer de modifications sans migration de réconciliation validée et revue humaine.

---

## 3. Plan d'Action Global pour Déploiement Pilote

### Phase 0 : Préparation (Semaine 1)
- [ ] Nommer DPO + publier coordonnées (`docs/PRIVACY_COMPLIANCE.md`)
- [ ] Finaliser DPA fournisseurs (Expo EAS, etc.)
- [ ] Ajouter colonnes consentement : `consent_photo_at`, `legal_guardian_consent`
- [ ] Implémenter endpoints RGPD : `/export/gdpr`, `/anonymize/[id]`
- [ ] Procédure breach formelle + exercice table-top
- [ ] Formation DPO + staff (session pré-pilote)

### Phase 1 : Réconciliation Migration (Semaine 2)
- [ ] Lecture seule Supabase Production : `supabase migration list`, `db dump`
- [ ] Documenter écarts exacts (Issue #157)
- [ ] Créer migration de réconciliation si nécessaire
- [ ] Revue humaine migration réconciliation
- [ ] Appliquer migration réconciliation (autorisation explicite)

### Phase 2 : Déploiement Migrations Multi-Écoles (Semaine 3)
- [ ] Appliquer migration #113 (frais, paiements, dépenses)
- [ ] Vérifier : tables `fees`, `payments`, `expenses` + RLS
- [ ] Déployer migrations #130 (8 migrations multi-écoles)
- [ ] Vérifier : tables `schools`, `school_memberships`, `teachers`, etc. + RLS par rôle
- [ ] Vérifier bucket `school-documents` + policies
- [ ] Valider données démo accessibles

### Phase 3 : Validation Pilote (Semaine 4)
- [ ] Tests E2E isolation multi-tenant (suite #224 — 205 tests)
- [ ] Tests manuels : authentification multi-écoles, dashboard, finances
- [ ] Test PWA Scanner + Mobile Expo avec vraie config Production
- [ ] Test bucket `student-photos` privé + URLs signées
- [ ] Test bucket `school-documents` avec vraie école
- [ ] Confirmer dashboard sections `scolarite` + `comptabilite` fonctionnelles

### Phase 4 : Lancement Pilote (Semaine 5+)
- [ ] Onboarding école pilote (UCAO-UUCo ou autre)
- [ ] Formation staff (directeur, registrar, comptable, profs)
- [ ] Support dédié première semaine
- [ ] Métriques adoption : scans/jour, paiements, erreurs
- [ ] Rétrospective post-pilote

---

## 4. Commandes Utiles pour Déploiement

### Lecture seule Production
```bash
# Lister migrations distantes
supabase migration list --project-ref <PROD_REF>

# Dump schéma seul
supabase db dump --schema-only --project-ref <PROD_REF> > prod_schema.sql

# Dump données (attention: données réelles!)
supabase db dump --data-only --project-ref <PROD_REF> > prod_data.sql

# Diff schéma local vs prod
supabase db diff --schema public --project-ref <PROD_REF> --local
```

### Application Migrations (APRÈS autorisation + backup)
```bash
# Appliquer migration spécifique
supabase migration up --include-all --project-ref <PROD_REF>

# Ou migration par migration
supabase db push --project-ref <PROD_REF>
```

### Vérification Post-Déploiement
```bash
# Vérifier tables
supabase db dump --schema-only --project-ref <PROD_REF> | grep -E "(CREATE TABLE|CREATE POLICY|CREATE INDEX)"

# Test RLS isolation (via API)
curl -H "Authorization: Bearer <token>" https://api.univia.school/api/schools/ecole-a/attendance
```

---

## 5. Matrice de Dépendances

| Issue | Dépend de | Bloque |
|-------|-----------|--------|
| #113 | #157 (réconciliation) | Pilote finances |
| #130 | #157, #113 | Pilote multi-écoles |
| #156 | — | ✅ Appliqué |
| #157 | Lecture seule Prod | #113, #130 |
| #156-165 | #130 | Pilote complet |

---

## 6. Checklist Pré-Déploiement (Definition of Done)

- [ ] Backup Production vérifié (taille, intégrité, restauration testée)
- [ ] Toutes migrations revues par 2 personnes minimum
- [ ] CI verte (205 tests passent)
- [ ] Plan de rollback documenté et validé
- [ ] Autorisation explicite mainteneur (écrit)
- [ ] DPO nommé et coordonnées publiées
- [ ] Colonne consentement ajoutées en Base
- [ ] Endpoints RGPD implémentés
- [ ] Procédure breach testée (exercice)
- [ ] DPA fournisseurs vérifiés
- [ ] Formation staff planifiée
- [ ] Métriques pilote définies (scans/jour, paiements, erreurs, adoption)

---

## 7. Contacts et Responsabilités

| Rôle | Responsable | Action Requise |
|------|-------------|----------------|
| **Mainteneur** | Marco | Autorisation déploiement, revue migrations |
| **DPO** | *À nommer* | RGPD, consentement, breach |
| **DevOps** | Marco | Backup, migrations, monitoring |
| **Support Pilote** | Marco + équipe | Onboarding, métriques, incidents |

---

## 8. Historique Versions

| Version | Date | Auteur | Changements |
|---------|------|--------|-------------|
| 1.0 | 2026-11-30 | Claude Opus 5.5 | Création initiale — État complet au 30/11/2026 |

---

**Note** : Ce document est vivant. Toute modification du plan nécessite mise à jour et revue mainteneur.
**Prochaine révision** : Après lecture seule Supabase Production (Phase 1).