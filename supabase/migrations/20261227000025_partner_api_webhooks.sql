-- UNIVIA — API partenaires, clés scopées et webhooks signés (#435).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Secrets stockés hachés uniquement. Abonnements webhook désactivés par
-- défaut : l'activation exige un contrat d'intégration complet, un test
-- sandbox et un coffre de secrets côté serveur (non fourni ici).

begin;

create table if not exists public.partner_api_keys (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  name text not null check (length(btrim(name)) between 2 and 120),
  key_prefix text not null check (length(key_prefix) between 8 and 20),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  scopes text[] not null check (array_length(scopes, 1) between 1 and 5),
  status text not null default 'active'
    check (status in ('active', 'revoked')),
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz,
  revoked_reason text
    check (revoked_reason is null
      or length(btrim(revoked_reason)) between 3 and 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (status <> 'revoked' or revoked_at is not null)
);

create table if not exists public.partner_webhook_subscriptions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  url text not null check (url ~ '^https://' and length(url) <= 500),
  event_types text[] not null
    check (array_length(event_types, 1) between 1 and 20),
  secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'disabled'
    check (status in ('disabled', 'active', 'revoked')),
  integration_name text
    check (integration_name is null
      or length(btrim(integration_name)) between 2 and 120),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.partner_webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null
    references public.partner_webhook_subscriptions(id) on delete restrict,
  event_id text not null
    check (length(btrim(event_id)) between 8 and 200),
  event_type text not null
    check (length(btrim(event_type)) between 3 and 120),
  status text not null default 'queued'
    check (status in ('queued', 'sent', 'failed', 'dead')),
  attempts integer not null default 0 check (attempts between 0 and 5),
  next_attempt_at timestamptz,
  last_status_code integer
    check (last_status_code is null or last_status_code between 100 and 599),
  last_error_code text
    check (last_error_code is null
      or length(btrim(last_error_code)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (subscription_id, event_id)
);

create index if not exists partner_api_keys_school_idx
  on public.partner_api_keys (school_id, status);
create index if not exists partner_webhook_subscriptions_school_idx
  on public.partner_webhook_subscriptions (school_id, status);
create index if not exists partner_webhook_deliveries_queue_idx
  on public.partner_webhook_deliveries (status, next_attempt_at)
  where status in ('queued', 'failed');

alter table public.partner_api_keys enable row level security;
alter table public.partner_webhook_subscriptions enable row level security;
alter table public.partner_webhook_deliveries enable row level security;
revoke all on public.partner_api_keys, public.partner_webhook_subscriptions,
  public.partner_webhook_deliveries from anon, authenticated;
grant all on public.partner_api_keys, public.partner_webhook_subscriptions,
  public.partner_webhook_deliveries to service_role;

commit;
