-- UNIVIA — Services de campus dormants (#440) : résidences, transport,
-- restauration. Migration additive. Application Production uniquement
-- après autorisation explicite, sauvegarde vérifiée, plan de retour et
-- revue humaine (#130).
--
-- Chaque service est désactivé par défaut et activable indépendamment,
-- seulement avec besoin validé et propriétaire fonctionnel. Capacité
-- bornée en base (occupied <= capacity) contre les affectations
-- concurrentes. Tarifs/pénalités null tant que non décidés/approuvés.

begin;

create table if not exists public.campus_service_settings (
  school_id uuid not null
    references public.schools(id) on delete restrict,
  service text not null
    check (service in ('residence', 'transport', 'restauration')),
  enabled boolean not null default false,
  validated_need_reference text
    check (validated_need_reference is null
      or length(btrim(validated_need_reference)) between 3 and 200),
  owner_role text
    check (owner_role is null or length(btrim(owner_role)) between 3 and 60),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (school_id, service),
  check (enabled = false
    or (validated_need_reference is not null and owner_role is not null))
);

create table if not exists public.campus_service_rules (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  service text not null
    check (service in ('residence', 'transport', 'restauration')),
  version integer not null check (version >= 1),
  tariff_gnf bigint check (tariff_gnf is null or tariff_gnf >= 0),
  penalty_gnf bigint check (penalty_gnf is null or penalty_gnf >= 0),
  status text not null default 'draft'
    check (status in ('draft', 'approved', 'retired')),
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (school_id, service, version),
  check (status <> 'approved'
    or (approved_by is not null and approved_at is not null))
);

-- Ressource d'un service : chambre/bâtiment, ligne/véhicule, point de
-- restauration. Le compteur d'occupation est borné par la capacité.
create table if not exists public.campus_service_resources (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  service text not null
    check (service in ('residence', 'transport', 'restauration')),
  name text not null check (length(btrim(name)) between 1 and 200),
  location text check (location is null or length(location) <= 200),
  capacity integer not null check (capacity between 1 and 100000),
  occupied integer not null default 0 check (occupied >= 0),
  status text not null default 'active'
    check (status in ('active', 'maintenance', 'closed', 'archived')),
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (occupied <= capacity)
);

create table if not exists public.campus_service_assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  service text not null
    check (service in ('residence', 'transport', 'restauration')),
  resource_id uuid not null
    references public.campus_service_resources(id) on delete restrict,
  member_user_id uuid not null
    references auth.users(id) on delete restrict,
  starts_on date,
  ends_on date,
  status text not null default 'active'
    check (status in ('active', 'cancelled', 'completed')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

-- Une seule affectation active par usager et par service.
create unique index if not exists campus_assignments_one_active
  on public.campus_service_assignments (school_id, service, member_user_id)
  where status = 'active';

-- Demandes de maintenance / incidents, par service.
create table if not exists public.campus_service_requests (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  service text not null
    check (service in ('residence', 'transport', 'restauration')),
  resource_id uuid
    references public.campus_service_resources(id) on delete restrict,
  reported_by uuid references auth.users(id) on delete set null,
  summary text not null check (length(btrim(summary)) between 3 and 500),
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'resolved', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.campus_service_events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  service text not null
    check (service in ('residence', 'transport', 'restauration')),
  event_type text not null check (event_type in (
    'assignment_created', 'assignment_cancelled', 'assignment_completed',
    'resource_status_changed', 'request_opened', 'request_resolved'
  )),
  resource_id uuid
    references public.campus_service_resources(id) on delete restrict,
  assignment_id uuid
    references public.campus_service_assignments(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  detail text check (detail is null or length(btrim(detail)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists campus_resources_school_idx
  on public.campus_service_resources (school_id, service, status);
create index if not exists campus_assignments_resource_idx
  on public.campus_service_assignments (school_id, resource_id, status);
create index if not exists campus_requests_school_idx
  on public.campus_service_requests (school_id, service, status, created_at desc);
create index if not exists campus_events_school_idx
  on public.campus_service_events (school_id, service, created_at desc);

alter table public.campus_service_settings enable row level security;
alter table public.campus_service_rules enable row level security;
alter table public.campus_service_resources enable row level security;
alter table public.campus_service_assignments enable row level security;
alter table public.campus_service_requests enable row level security;
alter table public.campus_service_events enable row level security;
revoke all on public.campus_service_settings, public.campus_service_rules,
  public.campus_service_resources, public.campus_service_assignments,
  public.campus_service_requests, public.campus_service_events
  from anon, authenticated;
grant all on public.campus_service_settings, public.campus_service_rules,
  public.campus_service_resources, public.campus_service_assignments,
  public.campus_service_requests
  to service_role;
-- Événements append-only : ni modification ni suppression.
grant select, insert on public.campus_service_events to service_role;

commit;
