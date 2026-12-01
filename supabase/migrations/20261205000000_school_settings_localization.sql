-- UNIVIA — Paramètres de localisation par établissement (Issue #240)
-- Ajoute langue, devise, fuseau horaire et formats par école.
-- Additive migration: préserve les tables existantes.
-- À exécuter après 20261129003920_20261128235000_school_roles_storage.sql.

begin;

-- 1. TABLE school_settings (1:1 avec schools)
create table if not exists public.school_settings (
  school_id uuid primary key references public.schools(id) on delete cascade,
  -- Localisation
  timezone text not null default 'Africa/Conakry'
    check (timezone ~ '^[A-Za-z]+/[A-Za-z_]+$'), -- Format IANA tz
  locale text not null default 'fr-FR'
    check (locale ~ '^[a-z]{2}-[A-Z]{2}$'), -- Format BCP 47
  -- Devise
  currency_code text not null default 'GNF'
    check (currency_code ~ '^[A-Z]{3}$'), -- ISO 4217
  currency_symbol text not null default 'FG',
  currency_decimals smallint not null default 0 check (currency_decimals >= 0 and currency_decimals <= 3),
  -- Formats
  date_format text not null default 'DD/MM/YYYY',
  time_format text not null default 'HH:mm',
  datetime_format text not null default 'DD/MM/YYYY HH:mm',
  number_format text not null default 'fr-FR', -- Pour Intl.NumberFormat
  -- Semaine
  week_start smallint not null default 1 check (week_start between 0 and 6), -- 0=Dimanche, 1=Lundi
  -- Métadonnées
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. INDEX
create index if not exists school_settings_timezone_idx on public.school_settings (timezone);
create index if not exists school_settings_locale_idx on public.school_settings (locale);
create index if not exists school_settings_currency_idx on public.school_settings (currency_code);

-- 3. RLS
alter table public.school_settings enable row level security;

revoke all on public.school_settings from anon, authenticated;

grant select on public.school_settings to authenticated;
grant insert, update on public.school_settings to authenticated;
grant all on public.school_settings to service_role;

-- Lecture : tout membre actif de l'école (via policies existantes sur schools/school_memberships)
create policy "school members read settings" on public.school_settings
  for select to authenticated
  using (
    exists (
      select 1 from public.school_memberships m
      where m.school_id = school_settings.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
    )
  );

-- Écriture : director, admin uniquement
create policy "school admin write settings" on public.school_settings
  for all to authenticated
  using (
    exists (
      select 1 from public.school_memberships m
      where m.school_id = school_settings.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin')
    )
  )
  with check (
    exists (
      select 1 from public.school_memberships m
      where m.school_id = school_settings.school_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('director', 'admin')
    )
  );

-- DEV platform : accès lecture/écriture complet
create policy "platform dev manage settings" on public.school_settings
  for all to authenticated
  using (
    exists (
      select 1 from public.app_user_roles r
      where r.user_id = auth.uid()
        and r.role = 'dev'
    )
  )
  with check (
    exists (
      select 1 from public.app_user_roles r
      where r.user_id = auth.uid()
        and r.role = 'dev'
    )
  );

-- 4. TRIGGER updated_at
create or replace function private.set_updated_at_school_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_updated_at_school_settings on public.school_settings;
create trigger set_updated_at_school_settings
  before update on public.school_settings
  for each row execute function private.set_updated_at_school_settings();

-- 5. DONNÉES PAR DÉFAUT POUR ÉCOLES EXISTANTES
-- Insère settings par défaut pour toutes les écoles sans settings
insert into public.school_settings (school_id, timezone, locale, currency_code, currency_symbol, currency_decimals,
  date_format, time_format, datetime_format, number_format, week_start)
select
  s.id,
  'Africa/Conakry',
  'fr-FR',
  'GNF',
  'FG',
  0,
  'DD/MM/YYYY',
  'HH:mm',
  'DD/MM/YYYY HH:mm',
  'fr-FR',
  1
from public.schools s
where not exists (
  select 1 from public.school_settings ss where ss.school_id = s.id
)
on conflict (school_id) do nothing;

-- 6. VUE UTILITAIRE : settings résolus pour API
create or replace view public.v_school_settings_resolved as
select
  s.id as school_id,
  s.name as school_name,
  s.slug,
  coalesce(ss.timezone, 'Africa/Conakry') as timezone,
  coalesce(ss.locale, 'fr-FR') as locale,
  coalesce(ss.currency_code, 'GNF') as currency_code,
  coalesce(ss.currency_symbol, 'FG') as currency_symbol,
  coalesce(ss.currency_decimals, 0) as currency_decimals,
  coalesce(ss.date_format, 'DD/MM/YYYY') as date_format,
  coalesce(ss.time_format, 'HH:mm') as time_format,
  coalesce(ss.datetime_format, 'DD/MM/YYYY HH:mm') as datetime_format,
  coalesce(ss.number_format, 'fr-FR') as number_format,
  coalesce(ss.week_start, 1) as week_start
from public.schools s
left join public.school_settings ss on ss.school_id = s.id;

-- Grants sur la vue
grant select on public.v_school_settings_resolved to authenticated;
grant all on public.v_school_settings_resolved to service_role;

-- RLS sur la vue (héritée de la table sous-jacente via policies)
-- Note: Les vues en PG n'ont pas de RLS propre, elles héritent des policies des tables sources
-- mais les policies sur schools + school_settings suffisent car la vue fait un LEFT JOIN

-- 7. FONCTION UTILITAIRE : Récupérer settings école courante
create or replace function private.current_school_settings()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(v)
  from public.v_school_settings_resolved v
  where v.school_id = (
    select m.school_id
    from public.school_memberships m
    where m.user_id = auth.uid()
      and m.status = 'active'
    limit 1
  )
$$;

grant execute on function private.current_school_settings() to authenticated, service_role;

-- 8. RPC PUBLIQUE : get_current_school_settings
-- Appelable depuis le client via supabase.rpc()
create or replace function public.get_current_school_settings()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select to_jsonb(v)
     from public.v_school_settings_resolved v
     where v.school_id = (
       select m.school_id
       from public.school_memberships m
       where m.user_id = auth.uid()
         and m.status = 'active'
       limit 1
     )
    ),
    -- Fallback defaults si pas de membership (ex: DEV platform)
    jsonb_build_object(
      'school_id', null,
      'school_name', null,
      'slug', null,
      'timezone', 'Africa/Conakry',
      'locale', 'fr-FR',
      'currency_code', 'GNF',
      'currency_symbol', 'FG',
      'currency_decimals', 0,
      'date_format', 'DD/MM/YYYY',
      'time_format', 'HH:mm',
      'datetime_format', 'DD/MM/YYYY HH:mm',
      'number_format', 'fr-FR',
      'week_start', 1
    )
  )
$$;

grant execute on function public.get_current_school_settings() to authenticated, service_role;

commit;