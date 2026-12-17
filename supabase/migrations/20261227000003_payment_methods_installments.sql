-- UNIVIA — Moyens de paiement et échéanciers étudiants (#313).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Les tables payment_methods / installments existent depuis 20261215000000
-- mais aucun paiement ne conservait son moyen ni sa référence, et aucun
-- échéancier n'était rattaché à un étudiant. Historique : moyen inconnu
-- explicite (null), jamais inventé.

begin;

alter table public.payments
  add column if not exists payment_method_id uuid
    references public.payment_methods(id) on delete set null,
  add column if not exists provider_reference text,
  add column if not exists proof_status text not null default 'declared';

alter table public.payments
  drop constraint if exists payments_proof_status_check;
alter table public.payments
  add constraint payments_proof_status_check
  check (proof_status in ('declared', 'provider_confirmed', 'none'));

alter table public.payments
  drop constraint if exists payments_provider_reference_check;
alter table public.payments
  add constraint payments_provider_reference_check
  check (provider_reference is null
    or length(btrim(provider_reference)) between 3 and 120);

create index if not exists payments_method_idx
  on public.payments (school_id, payment_method_id)
  where payment_method_id is not null;

-- Échéancier par étudiant : l'unicité historique (école, frais, numéro)
-- empêchait deux plans étudiants sur le même frais.
alter table public.installments
  add column if not exists student_id uuid
    references public.students(id) on delete cascade;

alter table public.installments
  drop constraint if exists installments_school_id_fee_id_installment_number_key;

create unique index if not exists installments_student_plan_uidx
  on public.installments (school_id, fee_id, student_id, installment_number)
  where student_id is not null;
create unique index if not exists installments_fee_plan_uidx
  on public.installments (school_id, fee_id, installment_number)
  where student_id is null;
create index if not exists installments_student_idx
  on public.installments (school_id, student_id)
  where student_id is not null;

-- Un moyen de paiement utilisé doit appartenir au même établissement et
-- être actif au moment de l'enregistrement.
create or replace function private.guard_payment_method_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_method_id is not null and not exists (
    select 1 from public.payment_methods m
    where m.id = new.payment_method_id
      and m.school_id = new.school_id
      and m.is_active
  ) then
    raise exception 'payment_method_not_active_in_school';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_payment_method_scope()
  from public, anon, authenticated;

drop trigger if exists payments_guard_method_scope on public.payments;
create trigger payments_guard_method_scope
  before insert or update of payment_method_id on public.payments
  for each row execute function private.guard_payment_method_scope();

commit;
