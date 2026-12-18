-- UNIVIA — Clôture de journée comptable (#536).
-- Migration additive. NON appliquée en Production : autorisation
-- explicite, sauvegarde vérifiée et revue humaine requises (#130),
-- notée au runbook section 9. Une clôture par école et par jour,
-- écart d'espèces explicite, aucun paiement modifié.

begin;

create table if not exists public.cash_closures (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  closure_date date not null,
  collected_gnf bigint not null check (collected_gnf >= 0),
  cash_expected_gnf bigint not null check (cash_expected_gnf >= 0),
  counted_cash_gnf bigint not null check (counted_cash_gnf >= 0),
  discrepancy_gnf bigint not null,
  payments_count integer not null check (payments_count >= 0),
  by_method jsonb not null default '{}'::jsonb,
  note text check (note is null or length(btrim(note)) between 3 and 500),
  closed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (discrepancy_gnf = counted_cash_gnf - cash_expected_gnf)
);

create unique index if not exists cash_closures_school_day_uidx
  on public.cash_closures (school_id, closure_date);

alter table public.cash_closures enable row level security;
revoke all on public.cash_closures from anon, authenticated;
grant select, insert on public.cash_closures to authenticated;
grant all on public.cash_closures to service_role;

drop policy if exists "cash closures read finance" on public.cash_closures;
create policy "cash closures read finance"
  on public.cash_closures
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'accountant')
  );

drop policy if exists "cash closures insert accountant" on public.cash_closures;
create policy "cash closures insert accountant"
  on public.cash_closures
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('accountant', 'admin')
    and closed_by = (select auth.uid())
  );

commit;
