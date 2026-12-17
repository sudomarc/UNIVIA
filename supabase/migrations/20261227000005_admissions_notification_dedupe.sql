-- UNIVIA — Admissions : notifications candidat idempotentes et délai de
-- pièces complémentaires (#320). Migration additive. Application
-- Production uniquement après autorisation explicite, sauvegarde
-- vérifiée, plan de retour et revue humaine (#130).
--
-- Le workflow (transitions auditées immuables, décision director seule,
-- documents vérifiés avant décision, conversion idempotente avec
-- matricule) existe déjà (20261211000000, 20261218000000, 20261225000002).
-- Manquaient : une clé de déduplication des notifications candidat pour
-- les retries, et un délai explicite de pièces complémentaires.

begin;

alter table public.candidate_notifications
  add column if not exists dedupe_key text;

alter table public.candidate_notifications
  drop constraint if exists candidate_notifications_dedupe_key_check;
alter table public.candidate_notifications
  add constraint candidate_notifications_dedupe_key_check
  check (dedupe_key is null or length(btrim(dedupe_key)) between 8 and 200);

create unique index if not exists candidate_notifications_dedupe_uidx
  on public.candidate_notifications (candidate_id, dedupe_key)
  where dedupe_key is not null;

alter table public.applications
  add column if not exists additional_docs_deadline date;

commit;
