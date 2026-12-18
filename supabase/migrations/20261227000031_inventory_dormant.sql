-- UNIVIA — Inventaire, équipements, laboratoires, maintenance (#441).
-- Migration additive. Application Production uniquement après
-- autorisation explicite, sauvegarde vérifiée, plan de retour et revue
-- humaine (#130).
--
-- Module optionnel désactivé par défaut. Identifiant stable par
-- équipement (numéro d'inventaire unique par établissement), historique
-- append-only, réservations sans chevauchement actif. Ne remplace pas
-- une comptabilité d'immobilisations réglementaire sans périmètre
-- validé (accounting_scope_reference).

begin;

create table if not exists public.inventory_settings (
  school_id uuid primary key
    references public.schools(id) on delete restrict,
  enabled boolean not null default false,
  validated_need_reference text
    check (validated_need_reference is null
      or length(btrim(validated_need_reference)) between 3 and 200),
  accounting_scope_reference text
    check (accounting_scope_reference is null
      or length(btrim(accounting_scope_reference)) between 3 and 200),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (enabled = false or validated_need_reference is not null)
);

create table if not exists public.inventory_assets (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  inventory_number text not null
    check (length(btrim(inventory_number)) between 3 and 80),
  category text not null check (length(btrim(category)) between 1 and 120),
  name text not null check (length(btrim(name)) between 1 and 300),
  supplier text check (supplier is null or length(supplier) <= 200),
  warranty_until date,
  location text check (location is null or length(location) <= 200),
  responsible_user_id uuid references auth.users(id) on delete set null,
  status text not null default 'in_stock'
    check (status in (
      'in_service', 'in_stock', 'in_maintenance', 'out_of_service', 'disposed'
    )),
  commissioned_on date,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, inventory_number)
);

create table if not exists public.inventory_reservations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  asset_id uuid not null
    references public.inventory_assets(id) on delete restrict,
  reserved_by uuid not null references auth.users(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'active'
    check (status in ('active', 'cancelled', 'completed')),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table if not exists public.inventory_work_orders (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  asset_id uuid not null
    references public.inventory_assets(id) on delete restrict,
  kind text not null default 'corrective'
    check (kind in ('preventive', 'corrective')),
  summary text not null check (length(btrim(summary)) between 3 and 500),
  parts_used text check (parts_used is null or length(parts_used) <= 1000),
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'waiting_parts', 'done', 'cancelled')),
  due_at timestamptz,
  reported_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.inventory_events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  asset_id uuid not null
    references public.inventory_assets(id) on delete restrict,
  event_type text not null check (event_type in (
    'registered', 'transferred', 'status_changed', 'breakdown_reported',
    'work_order_opened', 'work_order_done', 'disposed', 'inventory_count'
  )),
  actor_user_id uuid references auth.users(id) on delete set null,
  detail text check (detail is null or length(btrim(detail)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists inventory_assets_school_idx
  on public.inventory_assets (school_id, status, category);
create index if not exists inventory_reservations_asset_idx
  on public.inventory_reservations (school_id, asset_id, status, starts_at);
create index if not exists inventory_work_orders_school_idx
  on public.inventory_work_orders (school_id, status, due_at);
create index if not exists inventory_events_asset_idx
  on public.inventory_events (school_id, asset_id, created_at desc);

alter table public.inventory_settings enable row level security;
alter table public.inventory_assets enable row level security;
alter table public.inventory_reservations enable row level security;
alter table public.inventory_work_orders enable row level security;
alter table public.inventory_events enable row level security;
revoke all on public.inventory_settings, public.inventory_assets,
  public.inventory_reservations, public.inventory_work_orders,
  public.inventory_events from anon, authenticated;
grant all on public.inventory_settings, public.inventory_assets,
  public.inventory_reservations, public.inventory_work_orders
  to service_role;
-- Historique append-only : ni modification ni suppression.
grant select, insert on public.inventory_events to service_role;

commit;
