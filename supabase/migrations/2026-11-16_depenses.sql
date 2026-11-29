-- UNIVIA — schéma historique des dépenses.
-- À exécuter seulement après 20261124190000_academic_management_dev_roles.sql,
-- qui crée private.is_operational_user() et le registre app_user_roles.
-- Le projet connecté univia possède déjà la table expenses, mais sa création
-- n'apparaît pas dans l'historique Supabase ; réconcilier cet état séparément.

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  libelle text not null,
  categorie text not null check (categorie in (
    'salaires', 'fournitures', 'entretien', 'transport', 'energie', 'loyer', 'autre'
  )),
  montant_gnf integer not null check (montant_gnf > 0),
  date_depense date not null default current_date,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists expenses_date_idx on public.expenses (date_depense);
create index if not exists expenses_categorie_idx on public.expenses (categorie);

alter table public.expenses enable row level security;
grant select, insert, update, delete on public.expenses to authenticated;
revoke all on public.expenses from anon;

drop policy if exists "admin full access expenses" on public.expenses;
drop policy if exists "operational access expenses" on public.expenses;
create policy "operational access expenses" on public.expenses
  for all to authenticated
  using (private.is_operational_user())
  with check (private.is_operational_user());
