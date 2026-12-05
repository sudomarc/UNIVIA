# Analyse — Issue #350 : Tarif enseignant sur référence de deux heures

**Statut : DÉCISION MÉTIER MANQUANTE — aucune modification financière n'a été apportée au produit.**

## 1. Contexte

Issue #350 : "[P2] Intégrer le tarif enseignant sur référence de deux heures (décision métier requise)" — ouverte par le propriétaire produit le 3 décembre 2026.

État constaté sur `main` (HEAD 938c3b7) :
- PR #337 et PR #339 : fermées sans fusion.
- Commit `e12af50` ("feat: calculer la paie sur un tarif de deux heures") : présent uniquement sur la branche distante `feat/teacher-payroll-two-hour-rate`, **pas** ancêtre de `main`.
- `src/lib/teacher-payroll.ts` conserve `hourly_rate_gnf` et `salary_gnf = Math.round((totalHoursHundredths * teacher.hourly_rate_gnf) / 100)` (référence **une heure**).
- Aucune occurrence de `rate_per_2_hours_gnf` dans `src/` ni dans `supabase/migrations/`.
- 8 lignes `teacher_payrolls` existent en Production (non lues, non modifiées — accès Production interdit).

## 2. Décision métier — résultat de la vérification

**La règle « tarif enseignant exprimé sur une référence de deux heures » n'a pas été explicitement approuvée.**

Preuves :
- L'issue #350 indique elle-même : « Cette règle ne figure pas dans le journal de décisions du brainstorming, ni dans le registre DEC-001→DEC-047 / OPEN-001→OPEN-010 de la spécification maîtresse Notion. »
- Elle constitue donc une « règle financière non validée, sur des données de rémunération d'enseignants » qui « ne doit pas être intégrée sans validation explicite du propriétaire produit ».
- Les anciens ADR (ADR-0001, ADR-0002) et `docs/comptabilite.md` (section « Rémunération des enseignants ») définissent le tarif comme un **tarif horaire** (`hourly_rate_gnf`), jamais une référence de deux heures.
- Le commit `e12af50` est une implémentation non fusionnée ; il ne vaut pas validation métier.

**Conclusion : la condition d'implémentation n'est pas remplie.** Je n'applique aucun changement au calcul de paie, au schéma, aux routes, aux formulaires ni aux documents comptables.

## 3. État technique actuel (base de référence, inchangée)

### Calcul — `src/lib/teacher-payroll.ts`
```
salary_gnf = Math.round((totalHoursHundredths * hourly_rate_gnf) / 100)
```
- `hourly_rate_gnf` : tarif pour **1 heure** (GNF, entier).
- `total_hours` : somme des heures validées (centièmes d'heure).
- Arrondi au GNF entier (`Math.round`).

### Schéma — `supabase/migrations/20261128221000_teacher_management.sql` et `supabase/schema.sql`
- `public.teachers.hourly_rate_gnf bigint not null check (between 0 and 1000000000)`
- `public.teacher_payrolls.hourly_rate_gnf bigint not null check (between 0 and 1000000000)` (snapshot immuable figé à la finalisation)
- Fonction trigger `private.prepare_teacher_payroll_snapshot()` : `salary_gnf := round(total_hours * hourly_rate_gnf)`
- Trigger `prepare_teacher_payroll_snapshot` sur `before insert` de `teacher_payrolls`
- RLS activée, `authenticated` révoqué, accès `admin`/`dev` uniquement (hors demo)

### Routes API concernées par `hourly_rate_gnf`
- `GET/POST /api/teachers` (liste + création, champ `hourly_rate_gnf`)
- `PATCH /api/teachers/[id]` (modification du tarif)
- `GET/POST /api/teachers/payroll` (calcul + finalisation, lit `hourly_rate_gnf`)
- `GET /api/schools/[slug]/teachers` (liste tenant-scopée, expose `hourly_rate_gnf` sauf rôle registrar)
- `GET .../schools/[slug]/teachers/[teacherId]/activities` (fiche enseignant, lit `hourly_rate_gnf`)

### Formulaires
- `src/components/dashboard/TeachersManager.tsx` : saisie "Tarif horaire (GNF)", affichage `formatGnf(x) / h`, ligne de paie "Tarif / h".
- `src/components/schools/AcademicStructureManager.tsx` : saisie "Tarif horaire (GNF)".

### Tests
- `tests/teacher-payroll.test.ts` : 4 tests sur le comportement actuel (tarif horaire, prorata, arrondi, exclusions absent/annulé).

### Document comptable
- `docs/comptabilite.md`, section « Rémunération des enseignants » : « Le tarif horaire est défini sur la fiche enseignant, en GNF. »

## 4. Impact technique si la règle est validée (à ne faire qu'après décision)

Fichiers à modifier (inventaire, non appliqué ici) :

| Couche | Fichier | Changement attendu |
|--------|---------|--------------------|
| Lib calcul | `src/lib/teacher-payroll.ts` | `rate_per_2_hours_gnf`, `salary = round(total_hours * rate_per_2_hours / 2)`, arrondi GNF |
| Schéma | `supabase/migrations/20261128221000_teacher_management.sql` (+ nouveau fichier de migration incrémentale) | renommage `hourly_rate_gnf` → `rate_per_2_hours_gnf` sur `teachers` et `teacher_payrolls`, conversion historique ×2, mise à jour des checks et du trigger snapshot (`/ 2`) |
| Schéma complet | `supabase/schema.sql` | refléter le renommage |
| Trigger SQL | `private.prepare_teacher_payroll_snapshot()` | `salary_gnf := round(total_hours * rate_per_2_hours_gnf / 2)` |
| API | `src/app/api/teachers/route.ts` (GET/POST) | champ `rate_per_2_hours_gnf` |
| API | `src/app/api/teachers/[id]/route.ts` (PATCH) | champ `rate_per_2_hours_gnf` |
| API | `src/app/api/teachers/payroll/route.ts` (GET/POST) | lecture/écriture `rate_per_2_hours_gnf` |
| API | `src/app/api/schools/[slug]/teachers/route.ts` (GET/POST) | champ `rate_per_2_hours_gnf` |
| API | `.../schools/[slug]/teachers/[teacherId]/activities/route.ts` | lecture `rate_per_2_hours_gnf` |
| Form | `src/components/dashboard/TeachersManager.tsx` | libellé "Tarif 2 h (GNF)", affichage `/ 2 h" |
| Form | `src/components/schools/AcademicStructureManager.tsx` | libellé "Tarif 2 h (GNF)" |
| Doc | `docs/comptabilite.md` | section rémunération : tarif sur référence de deux heures |
| Doc | `docs/produit-architecture.md` | modèle additionnel paie |
| Tests | `tests/teacher-payroll.test.ts` | ajouts pour le nouveau calcul (prorata /2, arrondi) |

### Points de vigilance métier (si validé plus tard)
1. **Conversion historique × 2** : uniquement pour les anciennes valeurs horaires dont la sémantique est confirmée (une valeur stockée sous `hourly_rate_gnf` était bien un tarif 1h). À confirmer par le propriétaire produit — ne pas convertir sur une hypothèse.
2. **8 lignes `teacher_payrolls` Production** : snapshots historiques immuables. **Pas de recalcul rétroactif silencieux.** Conserver les snapshots tels quels (tarif 1h figé). Les nouvelles paies utilisent la référence 2h.
3. **Prorata** : le calcul reste au prorata des heures effectivement validées (heures × tarif 2h / 2), arrondi au GNF.
4. **Aucune mutation Production** sans autorisation explicite, sauvegarde vérifiée, plan d'exécution/retour et revue humaine.

## 5. Proposition de décision (à soumettre au propriétaire produit)

**Option A (recommandée) : valider explicitement la règle.**
- Rédiger une décision Notion (DEC-XX ou OPEN-XX) actant que le tarif enseignant est exprimé sur une référence de deux heures, avec :
  - date d'effet (à partir de quel mois de paie),
  - confirmation que les valeurs `hourly_rate_gnf` existantes sont des tarifs 1h (autorisant la conversion ×2),
  - traitement des 8 snapshots `teacher_payrolls` Production (conservation en l'état, pas de recalcul).
- Puis reprendre l'implémentation depuis `feat/teacher-payroll-two-hour-rate` (commit `e12af50`) en l'adaptant à `main`, avec migration incrémentale versionnée, tests, et revue humaine.

**Option B : rejeter la règle.**
- Conserver le tarif horaire actuel (`hourly_rate_gnf`). Cloturer l'issue #350 comme "ne sera pas implémenté".

**Option C : ajourner.**
- Laisser l'issue ouverte en attendant la décision ; aucun changement produit.

## 6. Ce qui attend une intervention humaine (bloquant)

1. **Validation ou rejet explicite de la règle « référence de deux heures » par le propriétaire produit** (décision écrite, pas seulement une PR).
2. **Confirmation de la sémantique des valeurs `hourly_rate_gnf` existantes** (sont-elles bien des tarifs 1h ?) — nécessaire avant toute conversion historique ×2.
3. **Décision sur les 8 lignes `teacher_payrolls` Production** (conservation des snapshots vs recalcul — recommandation : conservation, pas de recalcul rétroactif).
4. **Autorisation explicite pour toute migration Supabase Production** (sauvegarde vérifiée, plan d'exécution/retour, revue humaine).

## 7. Vérifications exécutées sur la base actuelle (aucune modification financière)

- `npm test` : **402 passés, 0 échoué** (inclut `tests/teacher-payroll.test.ts` qui verrouille le comportement tarif horaire actuel).
- `npm run lint` : **propre** (0 avertissement, `--max-warnings 0`).
- `npm run typecheck` : erreurs uniquement dans `.next/types/validator.ts` (fichier généré Next.js, gitignoré, pré-existant sur `main`, sans rapport avec le périmètre enseignant).
- Aucune migration n'a été appliquée. Aucune donnée Supabase Production n'a été lue ni modifiée.
- Branche : `docs/issue-350-teacher-payroll-decision-pending` (créée depuis `main`, aucun commit financier).

## 8. Recommandation

**Ne pas implémenter le tarif deux heures tant que la décision métier n'est pas prise.** Le travail technique est préparé (analyse ci-dessus) mais aucune règle n'est introduite dans le produit. L'issue #350 reste ouverte en attendant la décision du propriétaire produit.
