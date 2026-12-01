-- UNIVIA — Catalogue de plans, modules et entitlements (Issues #208, #209)
-- Additive migration: préserve les tables existantes.
-- À exécuter après 20261129003920_20261128235000_school_roles_storage.sql.

begin;

-- 1. CATALOGUE DES MODULES FONCTIONNELS
create table if not exists public.modules (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z_]+$'),
  name text not null,
  description text,
  category text not null check (category in ('core', 'academic', 'finance', 'admin', 'communication')),
  is_core boolean not null default false,
  sort_order smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. CATALOGUE DES PLANS D'ABONNEMENT
create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z_]+$'),
  name text not null,
  description text,
  price_monthly_gnf integer not null check (price_monthly_gnf >= 0),
  price_yearly_gnf integer not null check (price_yearly_gnf >= 0),
  max_schools integer not null default 1 check (max_schools >= 1),
  max_users_per_school integer not null default 100 check (max_users_per_school >= 1),
  max_students_per_school integer not null default 5000 check (max_students_per_school >= 1),
  max_storage_gb integer not null default 5 check (max_storage_gb >= 1),
  is_active boolean not null default true,
  sort_order smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. MATRICE PLAN × MODULE (quels modules inclus dans quel plan)
create table if not exists public.plan_modules (
  plan_id uuid not null references public.plans(id) on delete cascade,
  module_id uuid not null references public.modules(id) on delete cascade,
  is_included boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (plan_id, module_id)
);

-- 4. ABONNEMENTS PAR ÉCOLE
create table if not exists public.school_subscriptions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null unique references public.schools(id) on delete restrict,
  plan_id uuid not null references public.plans(id) on delete restrict,
  billing_cycle text not null default 'monthly' check (billing_cycle in ('monthly', 'yearly')),
  status text not null default 'active' check (status in ('active', 'past_due', 'cancelled', 'paused', 'trial')),
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz not null,
  cancelled_at timestamptz,
  trial_end timestamptz,
  -- Métadonnées facturation
  billing_email text,
  billing_name text,
  billing_address jsonb,
  payment_method jsonb,
  -- Gestion gracieuse
  grace_period_days smallint not null default 7,
  last_payment_at timestamptz,
  last_payment_amount_gnf integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. FACTURES SAAS
create table if not exists public.saas_invoices (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.school_subscriptions(id) on delete cascade,
  invoice_number text not null unique,
  amount_gnf integer not null check (amount_gnf > 0),
  currency_code text not null default 'GNF',
  status text not null default 'draft' check (status in ('draft', 'sent', 'paid', 'overdue', 'cancelled', 'refunded')),
  issue_date timestamptz not null default now(),
  due_date timestamptz not null,
  paid_at timestamptz,
  paid_amount_gnf integer default 0,
  payment_method text,
  payment_reference text,
  -- Ligne de détail (JSON pour flexibilité)
  line_items jsonb not null default '[]'::jsonb,
  -- PDF stocké dans bucket private
  pdf_storage_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. ENTITLEMENTS RÉSOLUS PAR ÉCOLE (vue matérialisée pour performance)
create table if not exists public.school_entitlements (
  school_id uuid primary key references public.schools(id) on delete cascade,
  plan_id uuid references public.plans(id) on delete set null,
  subscription_status text,
  -- Modules activés (calculés depuis plan_modules + subscription)
  active_modules text[] not null default '{}',
  -- Quotas effectifs (depuis plan + surcharges éventuelles)
  max_users integer,
  max_students integer,
  max_storage_gb integer,
  -- Flags capacités
  can_use_module_academic boolean not null default false,
  can_use_module_finance boolean not null default false,
  can_use_module_admin boolean not null default false,
  can_use_module_communication boolean not null default false,
  -- Métadonnées
  computed_at timestamptz not null default now(),
  computed_by text
);

-- 7. SUIVI USAGE PAR MODULE/ÉCOLE (pour monitoring quotas)
create table if not exists public.school_usage (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  module_code text not null,
  metric_name text not null, -- ex: 'api_calls', 'storage_mb', 'active_users', 'students_count'
  value integer not null default 0,
  period_start timestamptz not null,
  period_end timestamptz not null,
  recorded_at timestamptz not null default now(),
  unique (school_id, module_code, metric_name, period_start)
);

-- 8. INDEX
create index if not exists modules_category_idx on public.modules (category);
create index if not exists modules_code_idx on public.modules (code);
create index if not exists plans_code_idx on public.plans (code);
create index if not exists plans_active_idx on public.plans (is_active) where is_active;
create index if not exists school_subscriptions_school_idx on public.school_subscriptions (school_id);
create index if not exists school_subscriptions_status_idx on public.school_subscriptions (status);
create index if not exists school_subscriptions_period_idx on public.school_subscriptions (current_period_end);
create index if not exists saas_invoices_subscription_idx on public.saas_invoices (subscription_id);
create index if not exists saas_invoices_status_idx on public.saas_invoices (status);
create index if not exists saas_invoices_due_idx on public.saas_invoices (due_date) where status in ('sent', 'overdue');
create index if not exists school_entitlements_school_idx on public.school_entitlements (school_id);
create index if not exists school_usage_school_module_idx on public.school_usage (school_id, module_code);
create index if not exists school_usage_period_idx on public.school_usage (period_start, period_end);

-- 9. RLS
alter table public.modules enable row level security;
alter table public.plans enable row level security;
alter table public.plan_modules enable row level security;
alter table public.school_subscriptions enable row level security;
alter table public.saas_invoices enable row level security;
alter table public.school_entitlements enable row level security;
alter table public.school_usage enable row level security;

revoke all on public.modules, public.plans, public.plan_modules,
  public.school_subscriptions, public.saas_invoices, public.school_entitlements, public.school_usage
from anon, authenticated;

-- Modules & Plans : lecture pour tout membre école + DEV
grant select on public.modules, public.plans, public.plan_modules to authenticated;
grant select, insert, update on public.school_subscriptions, public.saas_invoices, public.school_entitlements, public.school_usage to authenticated;
grant all on public.modules, public.plans, public.plan_modules,
  public.school_subscriptions, public.saas_invoices, public.school_entitlements, public.school_usage
to service_role;

-- Policies modules/plans (lecture publique pour actifs)
create policy "public read active modules" on public.modules
  for select to authenticated
  using (true);

create policy "public read active plans" on public.plans
  for select to authenticated
  using (is_active = true);

-- School subscriptions : isolation tenant
create policy "school members read own subscription" on public.school_subscriptions
  for select to authenticated
  using (
    exists (
      select 1 from public.school_memberships m
      where m.school_id = school_subscriptions.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin', 'accountant')
    )
  );

create policy "school admin manage subscription" on public.school_subscriptions
  for all to authenticated
  using (
    exists (
      select 1 from public.school_memberships m
      where m.school_id = school_subscriptions.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin')
    )
  )
  with check (
    exists (
      select 1 from public.school_memberships m
      where m.school_id = school_subscriptions.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin')
    )
  );

-- DEV platform : accès complet
create policy "platform dev manage subscriptions" on public.school_subscriptions
  for all to authenticated
  using (
    exists (
      select 1 from public.app_user_roles r
      where r.user_id = auth.uid() and r.role = 'dev'
    )
  )
  with check (
    exists (
      select 1 from public.app_user_roles r
      where r.user_id = auth.uid() and r.role = 'dev'
    )
  );

-- Invoices : lecture comptable + admin
create policy "school finance read invoices" on public.saas_invoices
  for select to authenticated
  using (
    exists (
      select 1 from public.school_memberships m
      join public.school_subscriptions s on s.id = saas_invoices.subscription_id
      where m.school_id = s.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin', 'accountant')
    )
  );

-- School entitlements : lecture pour membres école
create policy "school members read entitlements" on public.school_entitlements
  for select to authenticated
  using (
    exists (
      select 1 from public.school_memberships m
      where m.school_id = school_entitlements.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
    )
  );

-- School usage : lecture admin/comptable
create policy "school admin read usage" on public.school_usage
  for select to authenticated
  using (
    exists (
      select 1 from public.school_memberships m
      where m.school_id = school_usage.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin', 'accountant')
    )
  );

-- DEV platform : lecture usage
create policy "platform dev read usage" on public.school_usage
  for select to authenticated
  using (
    exists (
      select 1 from public.app_user_roles r
      where r.user_id = auth.uid() and r.role = 'dev'
    )
  );

-- 10. TRIGGERS updated_at
create or replace function private.set_updated_at_modules()
returns trigger language plpgsql security definer set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;
create trigger set_updated_at_modules before update on public.modules for each row execute function private.set_updated_at_modules();

create or replace function private.set_updated_at_plans()
returns trigger language plpgsql security definer set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;
create trigger set_updated_at_plans before update on public.plans for each row execute function private.set_updated_at_plans();

create or replace function private.set_updated_at_school_subscriptions()
returns trigger language plpgsql security definer set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;
create trigger set_updated_at_school_subscriptions before update on public.school_subscriptions for each row execute function private.set_updated_at_school_subscriptions();

create or replace function private.set_updated_at_saas_invoices()
returns trigger language plpgsql security definer set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;
create trigger set_updated_at_saas_invoices before update on public.saas_invoices for each row execute function private.set_updated_at_saas_invoices();

-- 11. FONCTION : Calculer entitlements école (appelée lors changement abonnement)
create or replace function private.refresh_school_entitlements(p_school_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_subscription record;
  v_plan record;
  v_module_codes text[];
  v_has_academic boolean := false;
  v_has_finance boolean := false;
  v_has_admin boolean := false;
  v_has_communication boolean := false;
  v_max_users integer;
  v_max_students integer;
  v_max_storage integer;
begin
  -- Récupérer abonnement actif
  select s.*, p.* into v_subscription
  from public.school_subscriptions s
  join public.plans p on p.id = s.plan_id
  where s.school_id = p_school_id
    and s.status = 'active'
    and s.current_period_end > now()
  limit 1;

  if not found then
    -- Pas d'abonnement actif : entitlements vides (core seulement)
    v_module_codes := '{}';
    v_max_users := 10;
    v_max_students := 500;
    v_max_storage := 1;
  else
    -- Modules du plan
    select array_agg(m.code) into v_module_codes
    from public.plan_modules pm
    join public.modules m on m.id = pm.module_id
    where pm.plan_id = v_subscription.plan_id
      and pm.is_included = true;

    v_max_users := v_subscription.max_users_per_school;
    v_max_students := v_subscription.max_students_per_school;
    v_max_storage := v_subscription.max_storage_gb;

    -- Flags par catégorie
    select bool_or(m.category = 'academic') into v_has_academic
    from public.plan_modules pm
    join public.modules m on m.id = pm.module_id
    where pm.plan_id = v_subscription.plan_id and pm.is_included = true;

    select bool_or(m.category = 'finance') into v_has_finance
    from public.plan_modules pm
    join public.modules m on m.id = pm.module_id
    where pm.plan_id = v_subscription.plan_id and pm.is_included = true;

    select bool_or(m.category = 'admin') into v_has_admin
    from public.plan_modules pm
    join public.modules m on m.id = pm.module_id
    where pm.plan_id = v_subscription.plan_id and pm.is_included = true;

    select bool_or(m.category = 'communication') into v_has_communication
    from public.plan_modules pm
    join public.modules m on m.id = pm.module_id
    where pm.plan_id = v_subscription.plan_id and pm.is_included = true;
  end if;

  -- Upsert school_entitlements
  insert into public.school_entitlements (
    school_id, plan_id, subscription_status,
    active_modules, max_users, max_students, max_storage_gb,
    can_use_module_academic, can_use_module_finance,
    can_use_module_admin, can_use_module_communication,
    computed_at, computed_by
  ) values (
    p_school_id,
    v_subscription.plan_id,
    v_subscription.status,
    coalesce(v_module_codes, '{}'),
    coalesce(v_max_users, 10),
    coalesce(v_max_students, 500),
    coalesce(v_max_storage, 1),
    coalesce(v_has_academic, false),
    coalesce(v_has_finance, false),
    coalesce(v_has_admin, false),
    coalesce(v_has_communication, false),
    now(),
    'auto'
  )
  on conflict (school_id) do update set
    plan_id = excluded.plan_id,
    subscription_status = excluded.subscription_status,
    active_modules = excluded.active_modules,
    max_users = excluded.max_users,
    max_students = excluded.max_students,
    max_storage_gb = excluded.max_storage_gb,
    can_use_module_academic = excluded.can_use_module_academic,
    can_use_module_finance = excluded.can_use_module_finance,
    can_use_module_admin = excluded.can_use_module_admin,
    can_use_module_communication = excluded.can_use_module_communication,
    computed_at = excluded.computed_at,
    computed_by = excluded.computed_by;
end;
$$;

grant execute on function private.refresh_school_entitlements(uuid) to authenticated, service_role;

-- 12. TRIGGER : Refresh entitlements à la maj d'abonnement
create or replace function private.trigger_refresh_entitlements()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if TG_OP = 'INSERT' or TG_OP = 'UPDATE' then
    perform private.refresh_school_entitlements(NEW.school_id);
  elsif TG_OP = 'DELETE' then
    perform private.refresh_school_entitlements(OLD.school_id);
  end if;
  return NEW;
end;
$$;

drop trigger if exists trigger_refresh_school_entitlements on public.school_subscriptions;
create trigger trigger_refresh_school_entitlements
  after insert or update or delete on public.school_subscriptions
  for each row execute function private.trigger_refresh_entitlements();

-- 13. DONNÉES DE RÉFÉRENCE : Modules core
insert into public.modules (code, name, description, category, is_core, sort_order) values
  ('core', 'Cœur UNIVIA', 'Authentification, dashboard, gestion utilisateurs de base', 'core', true, 0),
  ('academic', 'Enseignement Académique', 'Cours, présences, emplois du temps, notes, LMD', 'academic', false, 10),
  ('finance', 'Finances & Comptabilité', 'Frais scolarité, paiements, dépenses, grand livre', 'finance', false, 20),
  ('admin', 'Administration Avancée', 'Gestion équipe, paramètres école, audit, imports', 'admin', false, 30),
  ('communication', 'Communication', 'Notifications, messagerie, annonces, documents', 'communication', false, 40),
  ('admissions', 'Admissions & Inscriptions', 'Candidatures, documents, workflows admission', 'academic', false, 50)
on conflict (code) do nothing;

-- 14. PLANS DE RÉFÉRENCE
insert into public.plans (code, name, description, price_monthly_gnf, price_yearly_gnf,
  max_schools, max_users_per_school, max_students_per_school, max_storage_gb,
  is_active, sort_order) values
  ('starter', 'Starter', 'Pour petites écoles - modules core + academic', 50000, 500000,
   1, 50, 1000, 2, true, 1),
  ('professional', 'Professionnel', 'Écoles moyennes - tous modules sauf admissions', 150000, 1500000,
   1, 200, 5000, 10, true, 2),
  ('enterprise', 'Entreprise', 'Grandes écoles / groupes - tous modules + multi-écoles', 300000, 3000000,
   5, 1000, 20000, 50, true, 3)
on conflict (code) do nothing;

-- 15. MATRICE PLAN × MODULE
insert into public.plan_modules (plan_id, module_id, is_included)
select p.id, m.id, true
from public.plans p, public.modules m
where p.code = 'starter' and m.code in ('core', 'academic')
union all
select p.id, m.id, true
from public.plans p, public.modules m
where p.code = 'professional' and m.code in ('core', 'academic', 'finance', 'admin', 'communication')
union all
select p.id, m.id, true
from public.plans p, public.modules m
where p.code = 'enterprise' and m.code in ('core', 'academic', 'finance', 'admin', 'communication', 'admissions')
on conflict (plan_id, module_id) do nothing;

commit;