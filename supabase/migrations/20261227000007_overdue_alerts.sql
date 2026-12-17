-- UNIVIA — Échéances dépassées et alertes sans sanctions (#316).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- overdue_alerts (20261215000000) exigeait un payment_id : une échéance
-- impayée n'a justement pas de paiement. Historique des alertes :
-- destinataire, canal, motif, résultat, retry, déduplication par palier.
-- Aucune sanction ni blocage automatique n'est créé ici.

begin;

alter table public.overdue_alerts
  alter column payment_id drop not null;

alter table public.overdue_alerts
  add column if not exists dedupe_key text,
  add column if not exists recipient_role text
    check (recipient_role is null
      or recipient_role in ('student', 'accountant')),
  add column if not exists channel text
    check (channel is null or channel in ('in_app', 'email', 'sms')),
  add column if not exists reason text
    check (reason is null or length(btrim(reason)) between 3 and 500),
  add column if not exists delivery_result text
    check (delivery_result is null
      or delivery_result in ('pending', 'sent', 'failed')),
  add column if not exists retry_count integer not null default 0
    check (retry_count >= 0),
  add column if not exists next_retry_at timestamptz,
  add column if not exists due_date date,
  add column if not exists threshold_days integer
    check (threshold_days is null or threshold_days > 0);

create unique index if not exists overdue_alerts_dedupe_uidx
  on public.overdue_alerts (school_id, dedupe_key)
  where dedupe_key is not null;
create index if not exists overdue_alerts_student_idx
  on public.overdue_alerts (school_id, student_id, created_at desc);

commit;
