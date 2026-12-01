# UNIVIA — Procédure de sauvegarde, restauration et rollback Production

> **Contexte** : UNIVIA utilise un **unique projet Supabase distant : le projet Production existant `univia`**. Aucune base staging/test n'existe. Toute opération Production nécessite autorisation explicite, sauvegarde vérifiée, plan d'exécution/retour et revue humaine.

---

## 1. Sauvegarde Production (Pre-deployment)

### 1.1 Sauvegarde Supabase (Base de données)

**Avant toute migration ou modification de schéma (SQL, RLS, Auth, Storage, configuration) :**

1. **Créer un backup manuel via Supabase Dashboard** :
   - Aller dans Project Settings > Database > Backups
   - Cliquer "Create new backup"
   - Attendre la confirmation "Backup completed"
   - Noter le `backup_id` et l'horodatage exact

2. **Vérifier l'intégrité du backup** :
   ```bash
   # Via Supabase CLI (si configuré avec service_role)
   supabase db dump --project-ref <PROJECT_ID> --schema-only > schema_backup_$(date +%Y%m%d_%H%M%S).sql
   supabase db dump --project-ref <PROJECT_ID> --data-only > data_backup_$(date +%Y%m%d_%H%M%S).sql
   ```
   - Vérifier que les fichiers ne sont pas vides
   - Vérifier la présence des tables critiques : `schools`, `school_memberships`, `classes`, `students`, `courses`, `attendance`, `fees`, `payments`, `expenses`, `teachers`, `audit_logs`, `academic_years`, `semesters`, `faculties`, `departments`, `programs`, `curriculum_versions`, `ues`, `ecs`, `administrative_enrollments`, `pedagogical_enrollments`, `academic_rules`

3. **Archiver le backup** :
   - Stocker les dumps dans un bucket privé versionné (ex: `supabase-backups/univia/<timestamp>/`)
   - Conserver au minimum 30 jours

### 1.2 Sauvegarde des migrations locales

Avant d'appliquer des migrations sur Production :
```bash
# Copier les fichiers de migration qui vont être appliqués
cp supabase/migrations/2026XXXXXX_*.sql /tmp/pre_deploy_migrations_$(date +%Y%m%d_%H%M%S)/
```

---

## 2. Plan d'exécution de migration

### 2.1 Template de plan (remplir avant chaque déploiement)

| Champ | Valeur |
|-------|--------|
| **Date prévue** | YYYY-MM-DD HH:MM (UTC) |
| **Auteur** | Nom + contact |
| **Revueurs** | Nom(s) + validation |
| **Migrations à appliquer** | Liste des fichiers `supabase/migrations/*.sql` |
| **Type de changement** | [ ] Schema only | [ ] Data migration | [ ] RLS | [ ] Auth | [ ] Storage | [ ] Config |
| **Impact estimé** | Faible / Moyen / Élevé |
| **Fenêtre de maintenance** | Début - Fin (UTC) |
| **Rollback plan** | Voir section 3 |

### 2.2 Checklist pré-déploiement

- [ ] Backup Supabase créé et vérifié (section 1.1)
- [ ] Migrations revues par au moins 2 personnes
- [ ] Tests CI passent (typecheck, lint, build, 183 tests)
- [ ] Tests E2E d'isolation multi-tenant passent (`npm test` incluant `multi-tenant-isolation.test.ts`)
- [ ] Plan de rollback documenté et validé
- [ ] Autorisation explicite du mainteneur obtenue (écrit)
- [ ] Fenêtre de maintenance communiquée aux parties prenantes

---

## 3. Procédure de Rollback

### 3.1 Rollback de migration SQL (échec partiel ou total)

**Si une migration échoue ou cause des régressions :**

1. **Ne PAS exécuter de migration inverse ad-hoc** — risque d'état incohérent
2. **Restaurer depuis le backup Supabase** :
   - Via Dashboard : Settings > Database > Backups > "Restore" sur le backup pré-déploiement
   - Ou via CLI : `supabase db restore --project-ref <PROJECT_ID> --backup-id <BACKUP_ID>`
3. **Vérifier l'état post-restore** :
   - Vérifier les tables critiques
   - Lancer les tests CI smoke tests
   - Confirmer l'accès aux endpoints API

### 3.2 Forward-fix (correctif avant) — préféré au rollback si possible

Si l'erreur est mineure et isolée :
1. Préparer une migration corrective incrémentale (nouveau fichier `2026XXXXXX_fix_*.sql`)
2. Faire relire la migration corrective
3. Appliquer la migration corrective sur Production
4. Valider avec tests ciblés

### 3.3 Rollback de configuration Auth / Storage

- **Auth** : Restaurer via backup Supabase uniquement (pas de rollback granulaire)
- **Storage** : Recréer les buckets/policies depuis les migrations ; les fichiers ne sont pas restaurés par le backup DB

---

## 4. Vérifications post-déploiement

### 4.1 Tests automatisés (immédiat)

```bash
# Lancer la suite de tests complète
npm run typecheck && npm run lint && npm run build && npm test
```

Critères de réussite :
- [ ] 183 tests passent (incluant `multi-tenant-isolation.test.ts`)
- [ ] Build Next.js réussi
- [ ] Aucune régression TypeScript/ESLint

### 4.2 Tests manuels critiques (dans les 30 min)

| Test | Description | Critère de réussite |
|------|-------------|---------------------|
| Auth login | Connexion Super Admin, Directeur, Admin, Professeur | Redirection correcte par rôle |
| Isolation tenant | Accès `/api/schools/school-a/...` avec user school-b | 403 retourné |
| Scan QR | Pointage via PWA scanner | Présence confirmée, doublon rejeté |
| Dashboard | Affichage planning, présences, absences | Données correctes par école |
| Finances | Scolarité & Comptabilité | RLS filtre par school_id |

### 4.3 Monitoring post-déploiement (24h)

- Surveiller les logs Supabase (Database > Logs)
- Surveiller les erreurs API (Dashboard > Logs > API)
- Vérifier les métriques : temps de réponse, taux d'erreur, connexions DB

---

## 5. Procédure d'urgence (Incident critique)

### 5.1 Déclenchement

Critères : perte de données, corruption DB, indisponibilité > 15 min, faille sécurité.

### 5.2 Actions immédiates

1. **Arrêter les déploiements** : Bloquer la branch `main` (GitHub branch protection)
2. **Restaurer le dernier backup sain** : Voir section 3.1
3. **Communiquer** : Notifier le mainteneur et les parties prenantes
4. **Analyser** : Identifier la cause racine avant tout redéploiement

### 5.3 Post-incident

- Rédiger un **Post-Mortem** (template : `docs/INCIDENT_POSTMORTEM_TEMPLATE.md`)
- Mettre à jour ce document si nécessaire
- Planifier les actions correctives

---

## 6. Références

- **Migrations multi-tenant** : `supabase/migrations/20261129003915_*`, `20261129003920_*`
- **Tests E2E isolation** : `tests/multi-tenant-isolation.test.ts` (183 tests)
- **CI/CD** : `.github/workflows/ci.yml`
- **Roadmap** : Issue #140 (P0 fondation sécurisée #130 puis #156–#165)
- **AGENTS.md** : Règles Production-only, pas de staging, revue humaine obligatoire

---

## 7. Historique des versions

| Version | Date | Auteur | Changements |
|---------|------|--------|-------------|
| 1.0 | 2026-11-30 | Claude Opus 5.5 | Création initiale (Issue #165) |

---

**Note** : Ce document est vivant. Toute modification de la procédure nécessite une mise à jour de ce fichier et une revue par le mainteneur.