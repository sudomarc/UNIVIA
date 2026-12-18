-- UNIVIA — Politiques de quotas configurables par établissement (#211).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Seuils et action (avertir/bloquer) configurables ; le blocage exige
-- une politique validée. Défaut applicatif : avertir, ne jamais
-- supprimer de données. Les mesures restent calculées côté serveur
-- sur des sources définies, jamais déclarées par le tenant.

begin;

create table if not exists public.quota_policies (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  metric_name text not null
    check (metric_name in ('users', 'students', 'storage_gb', 'scans')),
  warn_percent integer not null default 80
    check (warn_percent between 1 and 100),
  action text not null default 'warn' check (action in ('warn', 'block')),
  validated boolean not null default false,
  validated_by uuid references auth.users(id) on delete set null,
  validated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, metric_name),
  check (action <> 'block' or validated)
);

create index if not exists quota_policies_school_idx
  on public.quota_policies (school_id);

alter table public.quota_policies enable row level security;
revoke all on public.quota_policies from anon, authenticated;
grant select on public.quota_policies to authenticated;
grant all on public.quota_policies to service_role;

drop policy if exists "leadership reads quota policies"
  on public.quota_policies;
create policy "leadership reads quota policies"
  on public.quota_policies
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'accountant')
  );

commit;
