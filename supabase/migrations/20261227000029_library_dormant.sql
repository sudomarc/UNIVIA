-- UNIVIA — Bibliothèque universitaire dormante (#439).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Module optionnel désactivé par défaut. Pénalités désactivées sans
-- règle approuvée. Un seul prêt actif par exemplaire (unicité partielle)
-- et version optimiste contre les prêts concurrents.

begin;

create table if not exists public.library_settings (
  school_id uuid primary key
    references public.schools(id) on delete restrict,
  enabled boolean not null default false,
  validated_need_reference text
    check (validated_need_reference is null
      or length(btrim(validated_need_reference)) between 3 and 200),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (enabled = false or validated_need_reference is not null)
);

create table if not exists public.library_loan_rules (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  version integer not null check (version >= 1),
  loan_days integer not null check (loan_days between 1 and 365),
  max_concurrent_loans integer not null
    check (max_concurrent_loans between 1 and 100),
  penalty_per_day_gnf bigint
    check (penalty_per_day_gnf is null or penalty_per_day_gnf >= 0),
  status text not null default 'draft'
    check (status in ('draft', 'approved', 'retired')),
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (school_id, version),
  check (status <> 'approved'
    or (approved_by is not null and approved_at is not null))
);

create table if not exists public.library_titles (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  title text not null check (length(btrim(title)) between 1 and 500),
  authors text check (authors is null or length(authors) <= 500),
  publisher text check (publisher is null or length(publisher) <= 300),
  isbn text check (isbn is null or isbn ~ '^[0-9Xx-]{10,20}$'),
  edition text check (edition is null or length(edition) <= 120),
  subjects text[] not null default '{}',
  language text check (language is null or length(language) <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.library_copies (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  title_id uuid not null
    references public.library_titles(id) on delete restrict,
  barcode text not null
    check (length(btrim(barcode)) between 3 and 80),
  location text check (location is null or length(location) <= 200),
  status text not null default 'available'
    check (status in ('available', 'on_loan', 'reserved', 'lost', 'repair', 'archived')),
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, barcode)
);

create table if not exists public.library_loans (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  copy_id uuid not null
    references public.library_copies(id) on delete restrict,
  member_user_id uuid not null
    references auth.users(id) on delete restrict,
  loaned_at timestamptz not null default now(),
  due_at timestamptz not null,
  returned_at timestamptz,
  penalty_gnf bigint not null default 0 check (penalty_gnf >= 0),
  created_by uuid references auth.users(id) on delete set null,
  check (due_at > loaned_at),
  check (returned_at is null or returned_at >= loaned_at)
);

-- Un seul prêt actif par exemplaire, même en concurrence.
create unique index if not exists library_loans_one_active_per_copy
  on public.library_loans (copy_id) where returned_at is null;

create table if not exists public.library_reservations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  title_id uuid not null
    references public.library_titles(id) on delete restrict,
  member_user_id uuid not null
    references auth.users(id) on delete restrict,
  status text not null default 'waiting'
    check (status in ('waiting', 'fulfilled', 'cancelled', 'expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.library_digital_resources (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  title_id uuid references public.library_titles(id) on delete restrict,
  licence_expires_at timestamptz,
  access_scope text not null default 'all_members'
    check (access_scope in ('students', 'teachers', 'all_members')),
  rights_reference text not null
    check (length(btrim(rights_reference)) between 3 and 200),
  created_at timestamptz not null default now()
);

create table if not exists public.library_events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  event_type text not null check (event_type in (
    'loan_created', 'loan_returned', 'loan_renewed', 'reservation_created',
    'copy_lost', 'copy_repair', 'copy_archived', 'inventory'
  )),
  copy_id uuid references public.library_copies(id) on delete restrict,
  loan_id uuid references public.library_loans(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  detail text check (detail is null or length(btrim(detail)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists library_titles_school_idx
  on public.library_titles (school_id, title);
create index if not exists library_copies_title_idx
  on public.library_copies (school_id, title_id, status);
create index if not exists library_loans_member_idx
  on public.library_loans (school_id, member_user_id, returned_at);
create index if not exists library_reservations_queue_idx
  on public.library_reservations (school_id, title_id, status, created_at);
create index if not exists library_events_school_idx
  on public.library_events (school_id, created_at desc);

alter table public.library_settings enable row level security;
alter table public.library_loan_rules enable row level security;
alter table public.library_titles enable row level security;
alter table public.library_copies enable row level security;
alter table public.library_loans enable row level security;
alter table public.library_reservations enable row level security;
alter table public.library_digital_resources enable row level security;
alter table public.library_events enable row level security;
revoke all on public.library_settings, public.library_loan_rules,
  public.library_titles, public.library_copies, public.library_loans,
  public.library_reservations, public.library_digital_resources,
  public.library_events from anon, authenticated;
grant all on public.library_settings, public.library_loan_rules,
  public.library_titles, public.library_copies, public.library_loans,
  public.library_reservations, public.library_digital_resources
  to service_role;
-- Événements append-only : ni modification ni suppression.
grant select, insert on public.library_events to service_role;

commit;
