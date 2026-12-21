-- UNIVIA — Catalogue commercial : dépendances, versions, prix configurables (#208).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Distingue plan, module, dépendance et entitlement tenant. Prix, taxes,
-- devise et cycles sont des données configurables : NULL = non décidé,
-- jamais un prix inventé. Historique des versions de plans append-only.
-- Un changement de plan ne touche jamais les rôles des utilisateurs
-- (aucune écriture sur school_memberships ici).

begin;

alter table public.plans
  add column if not exists currency_code text
    check (currency_code is null or currency_code ~ '^[A-Z]{3}$'),
  add column if not exists tax_rate_bps integer
    check (tax_rate_bps is null or tax_rate_bps between 0 and 10000),
  add column if not exists billing_cycles text[] not null default '{}'
    check (billing_cycles <@ array['monthly', 'yearly']::text[]),
  add column if not exists catalog_version integer not null default 1
    check (catalog_version >= 1),
  add column if not exists matrix_validated_by uuid
    references auth.users(id) on delete set null,
  add column if not exists matrix_validated_at timestamptz;

create table if not exists public.module_dependencies (
  module_id uuid not null references public.modules(id) on delete cascade,
  depends_on_module_id uuid not null
    references public.modules(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (module_id, depends_on_module_id),
  check (module_id <> depends_on_module_id)
);

-- Dépendances techniques minimales : tout repose sur le cœur,
-- l'académique avancé suppose l'académique essentiel.
insert into public.module_dependencies (module_id, depends_on_module_id)
select m.id, core.id
from public.modules m
cross join public.modules core
where core.code = 'core' and m.code <> 'core'
on conflict do nothing;

insert into public.module_dependencies (module_id, depends_on_module_id)
select adv.id, acad.id
from public.modules adv
cross join public.modules acad
where adv.code = 'academic_advanced' and acad.code = 'academic'
on conflict do nothing;

create table if not exists public.plan_versions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans(id) on delete restrict,
  version integer not null check (version >= 1),
  snapshot jsonb not null,
  change_reason text not null
    check (length(btrim(change_reason)) between 3 and 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (plan_id, version)
);

create index if not exists plan_versions_plan_idx
  on public.plan_versions (plan_id, version desc);

alter table public.module_dependencies enable row level security;
alter table public.plan_versions enable row level security;
revoke all on public.module_dependencies, public.plan_versions
  from anon, authenticated;
grant select on public.module_dependencies, public.plan_versions
  to authenticated;
grant all on public.module_dependencies, public.plan_versions
  to service_role;

drop policy if exists "authenticated read module dependencies"
  on public.module_dependencies;
create policy "authenticated read module dependencies"
  on public.module_dependencies
  for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "authenticated read plan versions"
  on public.plan_versions;
create policy "authenticated read plan versions"
  on public.plan_versions
  for select to authenticated
  using (auth.uid() is not null);

commit;
