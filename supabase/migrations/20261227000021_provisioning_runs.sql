-- UNIVIA — Provisionnement idempotent et journal d'étapes (#213).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Une clé d'idempotence par demande : rejouer ne crée ni doublon de
-- tenant ni seconde invitation. Chaque étape est journalisée pour
-- reprendre après échec partiel. Aucun secret dans le snapshot.

begin;

create table if not exists public.provisioning_runs (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique
    check (length(btrim(idempotency_key)) between 8 and 200),
  school_id uuid references public.schools(id) on delete restrict,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  plan_code text not null check (plan_code ~ '^[a-z_]+$'),
  status text not null default 'in_progress'
    check (status in ('in_progress', 'failed', 'completed')),
  input_snapshot jsonb not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  check (status <> 'completed' or completed_at is not null)
);

create table if not exists public.provisioning_steps (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null
    references public.provisioning_runs(id) on delete restrict,
  step text not null check (step in (
    'validate_input', 'create_tenant', 'create_subscription',
    'resolve_entitlements', 'invite_director', 'init_academic_settings',
    'verify_isolation', 'acceptance_gate'
  )),
  status text not null default 'pending'
    check (status in ('pending', 'done', 'failed')),
  detail text
    check (detail is null or length(btrim(detail)) between 1 and 500),
  attempted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (run_id, step)
);

create index if not exists provisioning_runs_slug_idx
  on public.provisioning_runs (slug, created_at desc);
create index if not exists provisioning_steps_run_idx
  on public.provisioning_steps (run_id, status);

alter table public.provisioning_runs enable row level security;
alter table public.provisioning_steps enable row level security;
revoke all on public.provisioning_runs, public.provisioning_steps
  from anon, authenticated;
grant all on public.provisioning_runs, public.provisioning_steps
  to service_role;

commit;
