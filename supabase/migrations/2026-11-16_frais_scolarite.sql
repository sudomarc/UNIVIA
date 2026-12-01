-- UNIVIA — schéma historique des frais de scolarité.
-- À exécuter seulement après 20261124190000_academic_management_dev_roles.sql,
-- qui crée private.is_operational_user() et le registre app_user_roles.
-- Vérifier le schéma existant avant toute exécution : le projet connecté univia
-- possède déjà ces tables, mais leur création n'apparaît pas dans son historique
-- de migrations. Ce script est rendu ré-exécutable pour éviter un CREATE TABLE
-- en double ; il ne remplace pas le plan de réconciliation des migrations.

create table if not exists public.fees (
  id uuid primary key default gen_random_uuid(),
  classe_id uuid not null references public.classes(id) on delete cascade,
  libelle text not null,
  annee_scolaire text not null,
  montant_gnf integer not null check (montant_gnf > 0),
  echeance date,
  created_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  fee_id uuid not null references public.fees(id) on delete cascade,
  montant_gnf integer not null check (montant_gnf > 0),
  recu_le date not null default current_date,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists fees_classe_idx on public.fees (classe_id);
create index if not exists payments_student_idx on public.payments (student_id);
create index if not exists payments_fee_idx on public.payments (fee_id);

alter table public.fees enable row level security;
alter table public.payments enable row level security;

grant select, insert, update, delete on public.fees to authenticated;
grant select, insert, update, delete on public.payments to authenticated;
revoke all on public.fees from anon;
revoke all on public.payments from anon;

-- Supprimer les anciennes policies app_metadata : elles ne sont pas la source
-- d'autorisation supportée par l'application. Une policy permissive trop large
-- s'additionnerait aux nouvelles policies (OR) et annulerait le durcissement.
drop policy if exists "admin full access fees" on public.fees;
drop policy if exists "operational access fees" on public.fees;
create policy "operational access fees" on public.fees
  for all to authenticated
  using (private.is_operational_user())
  with check (private.is_operational_user());

drop policy if exists "admin full access payments" on public.payments;
drop policy if exists "operational access payments" on public.payments;
create policy "operational access payments" on public.payments
  for all to authenticated
  using (private.is_operational_user())
  with check (private.is_operational_user());
