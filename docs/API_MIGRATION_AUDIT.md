# UNIVIA — Audit de migration des API legacy vers tenant-scoped (Issue #159)

**Date** : 2026-11-30  
**Objectif** : Identifier les endpoints API legacy (non-tenant-scoped) qui nécessitent une migration vers le modèle `/api/schools/[slug]/*` et documenter le plan de migration.

---

## État actuel : Deux générations d'API coexistent

### Génération 1 : API Legacy (non-tenant-scoped) — 23 endpoints
Ces endpoints utilisent le modèle d'authentification Admin/DEV basé sur `app_metadata.role` et l'isolation `is_demo` :

| Endpoint | Méthodes | Remplacement tenant-scoped | Priorité | État |
|----------|----------|---------------------------|----------|------|
| `/api/attendance` | GET, POST | `/api/schools/[slug]/attendance` | Haute | 🔴 À migrer |
| `/api/attendance/[id]` | PATCH | `/api/schools/[slug]/attendance/[id]` | Haute | 🔴 À migrer |
| `/api/courses` | GET, POST | `/api/schools/[slug]/courses` | Haute | 🔴 À migrer |
| `/api/courses/[id]` | PATCH, DELETE | `/api/schools/[slug]/courses/[id]` | Haute | 🔴 À migrer |
| `/api/students` | GET, POST | `/api/schools/[slug]/students` | Haute | 🔴 À migrer |
| `/api/students/[id]` | PATCH, DELETE | `/api/schools/[slug]/students/[id]` | Haute | 🔴 À migrer |
| `/api/students/import` | POST | `/api/schools/[slug]/students/import` | Haute | 🔴 À migrer |
| `/api/teachers` | GET, POST | `/api/schools/[slug]/teachers` | Haute | 🔴 À migrer |
| `/api/teachers/[id]` | PATCH | `/api/schools/[slug]/teachers/[id]` | Haute | 🔴 À migrer |
| `/api/teachers/[id]/activities` | GET, POST | `/api/schools/[slug]/teachers/[id]/activities` | Haute | 🔴 À migrer |
| `/api/teachers/activities/[id]` | PATCH | `/api/schools/[slug]/teachers/activities/[id]` | Haute | 🔴 À migrer |
| `/api/teachers/payroll` | GET, POST | `/api/schools/[slug]/teachers/payroll` | Haute | 🔴 À migrer |
| `/api/scolarite` | GET | `/api/schools/[slug]/school-life/fees` | Haute | 🔴 À migrer |
| `/api/scolarite/frais` | GET, POST | `/api/schools/[slug]/school-life/fees` | Haute | 🔴 À migrer |
| `/api/scolarite/reglement` | POST | `/api/schools/[slug]/school-life/reglement` | Haute | 🔴 À migrer |
| `/api/scolarite/reglements` | GET | `/api/schools/[slug]/school-life/reglements` | Haute | 🔴 À migrer |
| `/api/scolarite/export` | GET | `/api/schools/[slug]/school-life/export` | Haute | 🔴 À migrer |
| `/api/comptabilite` | GET | `/api/schools/[slug]/accounting` | Haute | 🔴 À migrer |
| `/api/comptabilite/depense` | POST | `/api/schools/[slug]/accounting/expenses` | Haute | 🔴 À migrer |
| `/api/comptabilite/export` | GET | `/api/schools/[slug]/accounting/export` | Haute | 🔴 À migrer |
| `/api/dashboard` | GET | (intégré dans dashboard tenant) | Moyenne | 🔴 À migrer |
| `/api/dashboard/export` | GET | `/api/schools/[slug]/reports` | Moyenne | 🔴 À migrer |
| `/api/cartes/qr` | GET | `/api/schools/[slug]/cards/qr` | Haute | 🔴 À migrer |
| `/api/scan/context` | GET | `/api/schools/[slug]/scan/context` | Haute | 🔴 À migrer |
| `/api/scan` | POST | `/api/schools/[slug]/scan` | Haute | 🔴 À migrer |

### Génération 2 : API Tenant-scoped (nouvelles) — 35 endpoints
Ces endpoints utilisent le slug d'établissement, `resolveSchoolAccess`, et la matrice de capacités.

---

## Plan de migration recommandé

### Phase 1 : Migration des APIs de lecture (basse risque)
1. `/api/students` → `/api/schools/[slug]/students`
2. `/api/courses` → `/api/schools/[slug]/courses`
3. `/api/teachers` → `/api/schools/[slug]/teachers`
4. `/api/attendance` → `/api/schools/[slug]/attendance`

### Phase 2 : Migration des APIs d'écriture (moyenne risque)
1. `/api/students` POST → `/api/schools/[slug]/students` POST
2. `/api/courses` POST → `/api/schools/[slug]/courses` POST
3. `/api/teachers` POST → `/api/schools/[slug]/teachers` POST
3. `/api/attendance` POST → `/api/schools/[slug]/attendance` POST

### Phase 3 : Migration APIs Finance/RH (haute risque, nécessite tests)
1. `/api/scolarite/*` → `/api/schools/[slug]/school-life/*`
2. `/api/comptabilite/*` → `/api/schools/[slug]/accounting/*`
3. `/api/teachers/payroll` → `/api/schools/[slug]/teachers/payroll`

### Phase 4 : Migration Scanner/QR (critique pour PWA/mobile)
1. `/api/scan/context` → `/api/schools/[slug]/scan/context`
2. `/api/scan` → `/api/schools/[slug]/scan`
3. `/api/cartes/qr` → `/api/schools/[slug]/cards/qr`

### Phase 5 : Dépréciation et nettoyage
- Supprimer les anciens endpoints après validation en Production
- Mettre à jour le DashboardClient pour utiliser les nouveaux endpoints
- Mettre à jour le PWA Scanner et l'application mobile

---

## Métadonnées de migration par endpoint

Chaque migration doit suivre ce template :

```markdown
## Endpoint: /api/[legacy] → /api/schools/[slug]/[new]

**Validation pré-migration :**
- [ ] Tests unitaires existants passent
- [ ] Tests d'intégration simulateurs passent (tenant A vs tenant B)
- [ ] Matrice de capacités vérifiée (roleCanAccess)
- [ ] Rate limiting configuré
- [ ] Validation entrées/sorties identique

**Migration :**
- [ ] Nouvel endpoint créé avec resolveSchoolAccess + roleCanAccess
- [ ] Tests E2E isolation multi-tenant (tests/multi-tenant-isolation.test.ts)
- [ ] Documentation API à jour

**Post-migration :**
- [ ] Ancien endpoint déprécié (retourne 410 Gone avec header Link vers nouveau)
- [ ] DashboardClient mis à jour
- [ ] PWA/Expo client mis à jour si concerné
- [ ] Ancien code supprimé après période de grâce
```

---

## Dépendances

- **#160** (modèle identité single) : requis pour que `resolveSchoolAccess` valide correctement l'unicité école/utilisateur
- **#161** (invitations comptes existants) : requis pour la gestion des memberships
- **#158** (tests isolation) : validé par `tests/multi-tenant-isolation.test.ts` (184 tests passent)
- **#130** (déploiement Production) : migrations RLS/secu doivent être appliquées sur Production avant dépréciation legacy

---

## Métriques de couverture

| Catégorie | Legacy | Tenant-scoped | Couverture |
|-----------|--------|--------------|------------|
| Académique (étudiants, cours, enseignants) | 10 | 6 | 37% |
| Présences/Scan | 3 | 3 | 50% |
| Finance (scolarité, compta) | 6 | 5 | 45% |
| RH (enseignants, paie) | 5 | 3 | 37% |
| **Total** | **24** | **17** | **41%** |

---

## Notes importantes

1. **Ne pas casser le Dashboard Admin existant** : Le DashboardClient utilise encore les endpoints legacy. La migration doit se faire endpoint par endpoint avec une période de grâce.

2. **PWA Scanner** : Doit être migré en dernier (Phase 4) car c'est le point d'entrée principal pour les agents de pointage.

3. **Rétrocompatibilité** : Pendant la période de transition, les anciens endpoints peuvent rester actifs mais retourner un header `Deprecation: true` et `Link: <new-url>; rel="successor-version"`.

4. **Tests de non-régression** : Chaque migration doit ajouter des tests dans `tests/multi-tenant-isolation.test.ts` pour valider l'isolation.

5. **Production** : Aucune suppression d'endpoint legacy avant validation sur le projet Supabase Production existant (Issue #130).

---

## Statut Issue #159

**En cours** : Audit terminé, plan documenté. Prochaine étape : migrer Phase 1 (APIs de lecture).
