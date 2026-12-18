-- UNIVIA — Outbox de notifications métier (#221).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Une ligne par (tenant, destinataire, événement, clé de dédoublonnage,
-- canal) : rejouer un événement confirmé ne crée aucun doublon. Les
-- tentatives de délivrance sont append-only et observables. L'e-mail
-- reste supprimé tant qu'aucun fournisseur n'est configuré ; aucun
-- contenu sensible dans le payload (clés blanches côté application).

begin;

create table if not exists public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  recipient_user_id uuid not null
    references auth.users(id) on delete restrict,
  event_code text not null check (event_code in (
    'candidate.application_submitted', 'candidate.documents_requested',
    'candidate.deadline_reminder', 'candidate.decision_published',
    'candidate.stage_changed', 'enrollment.validated',
    'grade.results_published', 'payment.validated', 'schedule.changed'
  )),
  dedupe_key text not null
    check (dedupe_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$'),
  channel text not null check (channel in ('in_app', 'email')),
  mandatory boolean not null default false,
  status text not null default 'queued'
    check (status in ('queued', 'suppressed', 'sent', 'failed', 'dead')),
  suppression_reason text
    check (suppression_reason is null
      or length(btrim(suppression_reason)) between 1 and 120),
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object'),
  action_path text not null
    check (action_path ~ '^/[A-Za-z0-9/_-]+(\?[A-Za-z0-9_=&%-]+)?$'
      and position('..' in action_path) = 0),
  attempts integer not null default 0 check (attempts between 0 and 5),
  next_attempt_at timestamptz,
  last_error_code text
    check (last_error_code is null
      or length(btrim(last_error_code)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  check (status <> 'suppressed' or suppression_reason is not null),
  check (status <> 'sent' or sent_at is not null),
  unique (school_id, recipient_user_id, event_code, dedupe_key, channel)
);

create table if not exists public.notification_delivery_attempts (
  id uuid primary key default gen_random_uuid(),
  outbox_id uuid not null
    references public.notification_outbox(id) on delete restrict,
  attempt_no integer not null check (attempt_no between 1 and 5),
  outcome text not null check (outcome in ('sent', 'failed', 'suppressed')),
  error_code text
    check (error_code is null
      or length(btrim(error_code)) between 1 and 120),
  attempted_at timestamptz not null default now(),
  unique (outbox_id, attempt_no)
);

create index if not exists notification_outbox_queue_idx
  on public.notification_outbox (status, next_attempt_at)
  where status in ('queued', 'failed');
create index if not exists notification_outbox_recipient_idx
  on public.notification_outbox (school_id, recipient_user_id, created_at desc);
create index if not exists notification_delivery_attempts_outbox_idx
  on public.notification_delivery_attempts (outbox_id, attempt_no);

alter table public.notification_outbox enable row level security;
alter table public.notification_delivery_attempts enable row level security;
revoke all on public.notification_outbox,
  public.notification_delivery_attempts from anon, authenticated;
grant all on public.notification_outbox to service_role;
-- Journal append-only : ni modification ni suppression, même service.
grant select, insert on public.notification_delivery_attempts to service_role;

commit;
