-- UNIVIA — Facturation SaaS : avoirs, validation fiscale, règlements (#212).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Factures d'abonnement liées au tenant via son abonnement exact,
-- strictement séparées des paiements étudiants. Émission officielle
-- seulement après validation fiscale ; suivi manuel des règlements
-- avec références uniques tant qu'aucun prestataire n'est validé.

begin;

alter table public.saas_invoices
  add column if not exists kind text not null default 'invoice'
    check (kind in ('invoice', 'credit_note')),
  add column if not exists credit_of_id uuid
    references public.saas_invoices(id) on delete restrict,
  add column if not exists tax_rate_bps integer
    check (tax_rate_bps is null or tax_rate_bps between 0 and 10000),
  add column if not exists fiscal_validated boolean not null default false,
  add column if not exists fiscal_validated_by uuid
    references auth.users(id) on delete set null,
  add column if not exists fiscal_validated_at timestamptz,
  add column if not exists discount_gnf integer not null default 0
    check (discount_gnf >= 0);

alter table public.saas_invoices
  drop constraint if exists saas_invoices_credit_note_check;
alter table public.saas_invoices
  add constraint saas_invoices_credit_note_check
  check (kind <> 'credit_note' or credit_of_id is not null);

create table if not exists public.saas_payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null
    references public.saas_invoices(id) on delete restrict,
  amount_gnf integer not null check (amount_gnf > 0),
  currency_code text not null default 'GNF'
    check (currency_code ~ '^[A-Z]{3}$'),
  method text not null
    check (length(btrim(method)) between 2 and 80),
  reference text not null unique
    check (length(btrim(reference)) between 3 and 120),
  recorded_by uuid references auth.users(id) on delete set null,
  recorded_at timestamptz not null default now()
);

create index if not exists saas_payments_invoice_idx
  on public.saas_payments (invoice_id, recorded_at desc);

alter table public.saas_payments enable row level security;
revoke all on public.saas_payments from anon, authenticated;
grant select on public.saas_payments to authenticated;
grant all on public.saas_payments to service_role;

-- Lecture tenant via l'abonnement de son école ; écriture plateforme
-- uniquement (aucun règlement auto-déclaré par le tenant).
drop policy if exists "leadership reads saas payments"
  on public.saas_payments;
create policy "leadership reads saas payments"
  on public.saas_payments
  for select to authenticated
  using (
    exists (
      select 1
      from public.saas_invoices i
      join public.school_subscriptions s on s.id = i.subscription_id
      where i.id = saas_payments.invoice_id
        and s.school_id = (select private.current_school_id())
        and (select private.current_school_role())
          in ('director', 'admin', 'accountant')
    )
  );

commit;
