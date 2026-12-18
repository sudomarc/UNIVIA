-- UNIVIA — Délibération, instantané de règles et dépublication (#187).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Chaque résultat conserve la règle versionnée qui l'a produit
-- (référence + instantané), la référence de délibération/PV quand
-- l'établissement en exige une, et la trace d'une éventuelle
-- dépublication motivée. Aucun calcul officiel n'est inventé ici.

begin;

alter table public.student_results
  add column if not exists academic_rule_id uuid
    references public.academic_rules(id) on delete restrict,
  add column if not exists rule_snapshot jsonb,
  add column if not exists deliberation_reference text
    check (deliberation_reference is null
      or length(btrim(deliberation_reference)) between 3 and 120),
  add column if not exists unpublished_at timestamptz,
  add column if not exists unpublished_by uuid references auth.users(id) on delete set null,
  add column if not exists unpublish_reason text
    check (unpublish_reason is null
      or length(btrim(unpublish_reason)) between 3 and 500);

create index if not exists student_results_rule_idx
  on public.student_results (academic_rule_id)
  where academic_rule_id is not null;

commit;
