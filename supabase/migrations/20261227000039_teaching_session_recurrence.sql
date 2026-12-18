-- UNIVIA — Récurrence bornée des séances datées (#182).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Une génération récurrente explicite (hebdomadaire, nombre d'occurrences
-- borné côté serveur) crée une ligne par occurrence. La clé de génération
-- fournie par le client rend la génération idempotente : rejouer la même
-- demande ne crée aucun doublon. L'annulation reste par occurrence,
-- motivée, jamais de suppression.

begin;

alter table public.teaching_sessions
  add column if not exists recurrence_key text
    check (
      recurrence_key is null
      or length(btrim(recurrence_key)) between 8 and 128
    ),
  add column if not exists recurrence_index integer
    check (recurrence_index is null or recurrence_index between 0 and 51),
  add column if not exists recurrence_rule jsonb;

-- Cohérence : les trois colonnes de récurrence vont ensemble.
alter table public.teaching_sessions
  drop constraint if exists teaching_sessions_recurrence_coherence;
alter table public.teaching_sessions
  add constraint teaching_sessions_recurrence_coherence
  check (
    (recurrence_key is null and recurrence_index is null and recurrence_rule is null)
    or (recurrence_key is not null and recurrence_index is not null and recurrence_rule is not null)
  );

-- Idempotence de génération, scopée au tenant : une clé + un index =
-- une seule occurrence, quel que soit le nombre de rejeux.
create unique index if not exists teaching_sessions_recurrence_uidx
  on public.teaching_sessions (school_id, recurrence_key, recurrence_index)
  where recurrence_key is not null;

commit;
