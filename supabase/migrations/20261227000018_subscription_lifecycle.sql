-- UNIVIA — Cycle de vie des abonnements : historique tracé (#210).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Chaque transition est historisée avec acteur et motif ; la suspension
-- automatique exige une règle contractuelle validée (défaut : non).
-- Les entitlements sont recalculés par le trigger existant après chaque
-- transition. Aucune donnée tenant n'est supprimée par ce cycle de vie.

begin;

alter table public.school_subscriptions
  add column if not exists suspended_at timestamptz,
  add column if not exists suspension_reason text
    check (suspension_reason is null
      or length(btrim(suspension_reason)) between 3 and 500),
  add column if not exists contract_rule_validated boolean
    not null default false,
  add column if not exists cancelled_reason text
    check (cancelled_reason is null
      or length(btrim(cancelled_reason)) between 3 and 500);

create table if not exists public.subscription_events (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null
    references public.school_subscriptions(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete restrict,
  from_status text
    check (from_status is null or from_status in (
      'trial', 'active', 'past_due', 'paused', 'cancelled', 'expired'
    )),
  to_status text not null
    check (to_status in (
      'trial', 'active', 'past_due', 'paused', 'cancelled', 'expired'
    )),
  actor_id uuid references auth.users(id) on delete set null,
  actor_role text not null
    check (actor_role in ('dev', 'platform', 'director', 'admin', 'system')),
  reason text
    check (reason is null or length(btrim(reason)) between 3 and 500),
  automatic boolean not null default false,
  created_at timestamptz not null default now(),
  check (to_status not in ('paused', 'cancelled') or reason is not null)
);

create index if not exists subscription_events_subscription_idx
  on public.subscription_events (subscription_id, created_at desc);
create index if not exists subscription_events_school_idx
  on public.subscription_events (school_id, created_at desc);

alter table public.subscription_events enable row level security;
revoke all on public.subscription_events from anon, authenticated;
grant select on public.subscription_events to authenticated;
grant all on public.subscription_events to service_role;

drop policy if exists "leadership reads subscription events"
  on public.subscription_events;
create policy "leadership reads subscription events"
  on public.subscription_events
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'accountant')
  );

commit;
