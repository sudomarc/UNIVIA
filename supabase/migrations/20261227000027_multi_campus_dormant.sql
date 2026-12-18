-- UNIVIA — Multi-campus dormant au sein d'un établissement (#437).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Le tenant demeure l'établissement ; un campus n'est jamais un tenant.
-- Module désactivé par défaut : activation seulement avec référence de
-- besoin réel validé. Transferts historisés en append-only.

begin;

create table if not exists public.school_campus_settings (
  school_id uuid primary key
    references public.schools(id) on delete restrict,
  enabled boolean not null default false,
  validated_need_reference text
    check (validated_need_reference is null
      or length(btrim(validated_need_reference)) between 3 and 200),
  validated_travel_minutes integer
    check (validated_travel_minutes is null
      or validated_travel_minutes between 0 and 600),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (enabled = false or validated_need_reference is not null)
);

create table if not exists public.campuses (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  code text not null check (code ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  name text not null check (length(btrim(name)) between 2 and 160),
  status text not null default 'disabled'
    check (status in ('disabled', 'active', 'archived')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, code),
  unique (school_id, id)
);

create table if not exists public.campus_delegations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  campus_id uuid not null,
  user_id uuid not null references auth.users(id) on delete restrict,
  valid_from date not null,
  valid_until date check (valid_until is null or valid_until >= valid_from),
  revoked_at timestamptz,
  revoked_reason text
    check (revoked_reason is null
      or length(btrim(revoked_reason)) between 3 and 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (school_id, campus_id)
    references public.campuses (school_id, id) on delete restrict
);

create table if not exists public.campus_transfers (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  subject_type text not null check (subject_type in ('student', 'teacher')),
  subject_id uuid not null,
  from_campus_id uuid,
  to_campus_id uuid not null,
  reason text not null check (length(btrim(reason)) between 3 and 500),
  effective_on date not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (school_id, to_campus_id)
    references public.campuses (school_id, id) on delete restrict,
  foreign key (school_id, from_campus_id)
    references public.campuses (school_id, id) on delete restrict,
  check (from_campus_id is null or from_campus_id <> to_campus_id)
);

create index if not exists campuses_school_idx
  on public.campuses (school_id, status);
create index if not exists campus_delegations_user_idx
  on public.campus_delegations (school_id, user_id, campus_id);
create index if not exists campus_transfers_subject_idx
  on public.campus_transfers (school_id, subject_type, subject_id, effective_on desc);

alter table public.school_campus_settings enable row level security;
alter table public.campuses enable row level security;
alter table public.campus_delegations enable row level security;
alter table public.campus_transfers enable row level security;
revoke all on public.school_campus_settings, public.campuses,
  public.campus_delegations, public.campus_transfers
  from anon, authenticated;
grant all on public.school_campus_settings, public.campuses,
  public.campus_delegations to service_role;
-- Transferts append-only : ni modification ni suppression.
grant select, insert on public.campus_transfers to service_role;

commit;
