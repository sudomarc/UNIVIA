-- UNIVIA — Décisions de progression tracées : proposition, règle, motif (#189).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Chaque décision renvoie à la règle versionnée et au résultat source ;
-- une décision manuelle (écart à la proposition ou sans proposition)
-- exige un motif. Aucune règle par défaut non validée n'est créée.

begin;

alter table public.student_progressions
  add column if not exists academic_rule_id uuid
    references public.academic_rules(id) on delete restrict,
  add column if not exists proposal_outcome text
    check (proposal_outcome is null or proposal_outcome in (
      'admitted', 'repeating', 'deferred', 'graduated', 'withdrawn'
    )),
  add column if not exists is_manual boolean not null default false,
  add column if not exists decision_reason text
    check (decision_reason is null
      or length(btrim(decision_reason)) between 3 and 1000),
  add column if not exists repeat_count integer not null default 0
    check (repeat_count >= 0);

alter table public.student_progressions
  drop constraint if exists student_progressions_manual_reason_check;
alter table public.student_progressions
  add constraint student_progressions_manual_reason_check
  check (not is_manual or decision_reason is not null);

commit;
