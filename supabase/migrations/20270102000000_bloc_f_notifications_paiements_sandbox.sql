-- UNIVIA — Bloc F (#586/#587/#221) : notifications WhatsApp/SMS SIMULÉES
-- sur l'outbox existante et Orange Money SANDBOX branché à la comptabilité.
-- Migration additive. NON appliquée en Production par défaut : application
-- uniquement après autorisation explicite, sauvegarde vérifiée, plan de
-- retour et revue humaine (voir docs/RUNBOOK_BLOC_F.md).
--
-- Garde-fous encodés en base :
-- - aucun envoi réel : les tentatives portent provider='simulated' (ou
--   'in_app'/'email' historique) et real_send=false, contrainte dure ;
--   un futur fournisseur réel exigera une nouvelle migration + décision
--   fournisseur/coût de Patrick (#221).
-- - aucun paiement réel : les transactions Orange Money portent
--   mode='sandbox' par contrainte ; le mode live est refusé en base
--   comme dans le code (fail closed) tant que compte marchand, frais et
--   autorisation explicite ne sont pas décidés (#587).
-- - isolation tenant : clés étrangères composites (school_id, ...) sur
--   étudiant/frais, unicité transaction et référence fournisseur par école.

begin;

-- 1. Outbox : canaux whatsapp/sms, statut 'simulated' (jamais 'sent' pour
--    un message qui n'a pas quitté la plateforme), catalogue d'événements
--    aligné sur NOTIFICATION_EVENT_CATALOG + rappels dormants (#586).
alter table public.notification_outbox
  drop constraint if exists notification_outbox_channel_check,
  drop constraint if exists notification_outbox_status_check,
  drop constraint if exists notification_outbox_event_code_check;

alter table public.notification_outbox
  add constraint notification_outbox_channel_check
    check (channel in ('in_app', 'email', 'whatsapp', 'sms')),
  add constraint notification_outbox_status_check
    check (status in ('queued', 'suppressed', 'sent', 'simulated', 'failed', 'dead')),
  add constraint notification_outbox_event_code_check
    check (event_code in (
      'candidate.application_submitted', 'candidate.documents_requested',
      'candidate.deadline_reminder', 'candidate.decision_published',
      'candidate.stage_changed', 'enrollment.validated',
      'grade.results_published', 'payment.validated',
      'payment.overdue_alert', 'action_request.decided',
      'action_request.dormant_reminder', 'schedule.changed',
      'guardian.monthly_attendance_report',
      'finance.monthly_report_generated'
    ));

-- 2. Journal de tentatives : canal, fournisseur et preuve d'absence
--    d'envoi réel. Append-only inchangé (select/insert service_role).
alter table public.notification_delivery_attempts
  add column if not exists channel text
    check (channel is null or channel in ('in_app', 'email', 'whatsapp', 'sms')),
  add column if not exists provider text not null default 'in_app'
    check (provider in ('in_app', 'email', 'simulated')),
  add column if not exists real_send boolean not null default false,
  add column if not exists provider_message_id text
    check (provider_message_id is null
      or length(btrim(provider_message_id)) between 3 and 200);

alter table public.notification_delivery_attempts
  drop constraint if exists notification_delivery_attempts_outcome_check,
  drop constraint if exists notification_delivery_attempts_real_send_check;
alter table public.notification_delivery_attempts
  add constraint notification_delivery_attempts_outcome_check
    check (outcome in ('sent', 'simulated', 'failed', 'suppressed')),
  -- Fail closed : aucune tentative réelle ne peut être journalisée tant
  -- que la décision fournisseur/coût (#221) n'est pas prise et migrée.
  add constraint notification_delivery_attempts_real_send_check
    check (real_send = false);

-- 3. Préférences message : numéro E.164 explicite (jamais deviné),
--    WhatsApp désactivé par défaut, désabonnements par événement.
alter table public.user_notification_preferences
  add column if not exists whatsapp_enabled boolean not null default false,
  add column if not exists phone_e164 text
    check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  add column if not exists opted_out_events text[] not null default '{}';

-- 4. Transactions Orange Money sandbox : écriture traçable, rapprochée
--    de l'étudiant et de l'échéancier du tenant, exceptions isolées pour
--    la comptabilité (partiel, supérieur, doublon, référence inconnue).
create table if not exists public.orange_money_sandbox_transactions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null,
  fee_id uuid not null,
  transaction_id text not null
    check (transaction_id ~ '^om-sbx-[A-Za-z0-9_-]{4,80}$'),
  provider_reference text not null
    check (provider_reference ~ '^OMSBX-[A-Za-z0-9_-]{4,80}$'),
  amount_gnf integer not null check (amount_gnf > 0 and amount_gnf <= 100000000),
  -- Fail closed : le mode réel n'existe pas en base.
  mode text not null default 'sandbox' check (mode = 'sandbox'),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'reconciled', 'exception')),
  exception_code text
    check (exception_code is null or exception_code in (
      'doublon_rejete', 'montant_partiel', 'montant_superieur',
      'reference_inconnue', 'destinataire_hors_tenant', 'montant_inattendu'
    )),
  -- Comptable/direction ayant initié la simulation : acteur humain
  -- traçable de l'écriture comptable et de la validation du paiement.
  initiated_by uuid not null references auth.users(id) on delete restrict,
  payment_id uuid references public.payments(id) on delete restrict,
  receipt_reference text
    check (receipt_reference is null
      or length(btrim(receipt_reference)) between 8 and 80),
  receipt_sha256 text
    check (receipt_sha256 is null or receipt_sha256 ~ '^[0-9a-f]{64}$'),
  balance_after_gnf integer
    check (balance_after_gnf is null or balance_after_gnf >= 0),
  confirmed_at timestamptz,
  reconciled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, transaction_id),
  unique (school_id, provider_reference),
  foreign key (school_id, student_id)
    references public.students (school_id, id) on delete restrict,
  foreign key (school_id, fee_id)
    references public.fees (school_id, id) on delete restrict,
  check (status <> 'exception' or exception_code is not null),
  check (status <> 'reconciled' or (payment_id is not null
    and receipt_reference is not null and reconciled_at is not null))
);

create index if not exists orange_money_sandbox_school_status_idx
  on public.orange_money_sandbox_transactions (school_id, status, created_at desc);
create index if not exists orange_money_sandbox_student_fee_idx
  on public.orange_money_sandbox_transactions (school_id, student_id, fee_id);

-- 5. Anti-rejeu webhook : un event_id signé n'est consommé qu'une fois,
--    journal append-only (select/insert service_role uniquement).
create table if not exists public.orange_money_webhook_events (
  event_id text primary key
    check (event_id ~ '^[A-Za-z0-9._:-]{8,120}$'),
  school_id uuid not null references public.schools(id) on delete restrict,
  transaction_id text not null
    check (transaction_id ~ '^om-sbx-[A-Za-z0-9_-]{4,80}$'),
  received_at timestamptz not null default now()
);

-- 6. Idempotence comptable : une référence fournisseur sandbox ne peut
--    créditer qu'un seul paiement par école (anti double crédit).
create unique index if not exists payments_sandbox_provider_reference_uidx
  on public.payments (school_id, provider_reference)
  where provider_reference like 'OMSBX-%';

alter table public.orange_money_sandbox_transactions enable row level security;
alter table public.orange_money_webhook_events enable row level security;
revoke all on public.orange_money_sandbox_transactions,
  public.orange_money_webhook_events from anon, authenticated;
grant select, insert, update on public.orange_money_sandbox_transactions
  to service_role;
grant select, insert on public.orange_money_webhook_events to service_role;

commit;
