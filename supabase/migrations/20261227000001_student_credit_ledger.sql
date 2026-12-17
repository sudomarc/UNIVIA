-- UNIVIA — Crédit étudiant : ledger immuable et affectation atomique (#303).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Les tables student_credits / student_credit_usages (20261215000000)
-- conservent un solde modifiable ; ce ledger devient la source de vérité :
-- chaque création, utilisation, annulation ou correction est une écriture
-- immuable, idempotente, visible par la comptabilité seule.

begin;

create table if not exists public.student_credit_ledger (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  entry_type text not null check (entry_type in (
    'credit_created', 'credit_applied', 'credit_cancelled', 'correction'
  )),
  amount_gnf integer not null check (amount_gnf > 0),
  payment_id uuid references public.payments(id) on delete restrict,
  fee_id uuid references public.fees(id) on delete restrict,
  idempotency_key text not null check (length(btrim(idempotency_key)) between 8 and 160),
  reason text check (reason is null or length(btrim(reason)) between 3 and 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (school_id, idempotency_key)
);

create index if not exists student_credit_ledger_student_idx
  on public.student_credit_ledger (school_id, student_id, created_at);
create index if not exists student_credit_ledger_fee_idx
  on public.student_credit_ledger (fee_id) where fee_id is not null;

alter table public.student_credit_ledger enable row level security;
revoke all on public.student_credit_ledger from anon, authenticated;
grant select, insert on public.student_credit_ledger to authenticated;
grant all on public.student_credit_ledger to service_role;

drop policy if exists "accountant manage student credit ledger"
  on public.student_credit_ledger;
create policy "accountant manage student credit ledger"
  on public.student_credit_ledger
  for all to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'accountant'
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'accountant'
  );

-- Immuabilité : aucune modification ni suppression d'écriture, même par la
-- comptabilité ; une correction est une nouvelle écriture.
create or replace function private.guard_student_credit_ledger_immutable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'student_credit_ledger_immutable';
end;
$$;

revoke all on function private.guard_student_credit_ledger_immutable()
  from public, anon, authenticated;

drop trigger if exists student_credit_ledger_immutable
  on public.student_credit_ledger;
create trigger student_credit_ledger_immutable
  before update or delete on public.student_credit_ledger
  for each row execute function private.guard_student_credit_ledger_immutable();

-- Solde dérivé du ledger.
create or replace function private.student_credit_balance(
  p_school_id uuid,
  p_student_id uuid
)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(
    case when entry_type in ('credit_created', 'correction')
      then amount_gnf else -amount_gnf end
  ), 0)::integer
  from public.student_credit_ledger
  where school_id = p_school_id and student_id = p_student_id
$$;

revoke all on function private.student_credit_balance(uuid, uuid)
  from public, anon, authenticated;

-- Création du crédit de trop-perçu après validation comptable (#302 -> #303).
-- Idempotent par paiement : rejouer la validation ne crée pas de second crédit.
create or replace function public.create_student_credit_from_payment(
  p_payment_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_school_id uuid := (select private.current_school_id());
  v_payment record;
  v_fee_amount integer;
  v_collected integer;
  v_already_credited integer;
  v_overpayment integer;
begin
  if (select private.current_school_role()) <> 'accountant' then
    raise exception 'accountant_required';
  end if;

  select p.id, p.school_id, p.student_id, p.fee_id, p.validation_status
    into v_payment
  from public.payments p
  where p.id = p_payment_id and p.school_id = v_school_id;
  if not found then
    raise exception 'payment_not_found';
  end if;
  if v_payment.validation_status <> 'validated' then
    return 0;
  end if;

  -- Verrou par étudiant : sérialise création et affectation concurrentes.
  perform pg_advisory_xact_lock(
    hashtextextended(v_school_id::text || ':' || v_payment.student_id::text, 303)
  );

  select f.montant_gnf into v_fee_amount
  from public.fees f where f.id = v_payment.fee_id;

  select coalesce(sum(p.montant_gnf), 0)::integer into v_collected
  from public.payments p
  where p.school_id = v_school_id
    and p.student_id = v_payment.student_id
    and p.fee_id = v_payment.fee_id
    and p.validation_status in ('validated', 'legacy');

  select coalesce(sum(l.amount_gnf), 0)::integer into v_already_credited
  from public.student_credit_ledger l
  where l.school_id = v_school_id
    and l.student_id = v_payment.student_id
    and l.fee_id = v_payment.fee_id
    and l.entry_type = 'credit_created';

  v_overpayment := greatest(0, v_collected - v_fee_amount - v_already_credited);
  if v_overpayment = 0 then
    return 0;
  end if;

  insert into public.student_credit_ledger (
    school_id, student_id, entry_type, amount_gnf,
    payment_id, fee_id, idempotency_key, created_by
  ) values (
    v_school_id, v_payment.student_id, 'credit_created', v_overpayment,
    v_payment.id, v_payment.fee_id,
    'overpayment:' || v_payment.id::text, (select auth.uid())
  )
  on conflict (school_id, idempotency_key) do nothing;

  return v_overpayment;
end;
$$;

revoke all on function public.create_student_credit_from_payment(uuid)
  from public, anon;
grant execute on function public.create_student_credit_from_payment(uuid)
  to authenticated;

-- Affectation automatique atomique : obligations = frais de la classe de
-- l'étudiant, reste dû = montant - encaissés validés - crédit déjà affecté.
-- Ordre : échéance la plus proche d'abord (la priorité obligatoire/
-- facultatif arrive avec les catégories de barèmes #312 ; le modèle pur
-- src/lib/student-credit.ts applique déjà cette priorité).
create or replace function public.apply_student_credit(
  p_student_id uuid,
  p_idempotency_key text
)
returns table (fee_id uuid, applied_gnf integer, remaining_due_gnf integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_school_id uuid := (select private.current_school_id());
  v_balance integer;
  v_obligation record;
  v_applied integer;
begin
  if (select private.current_school_role()) <> 'accountant' then
    raise exception 'accountant_required';
  end if;
  if p_idempotency_key is null
     or length(btrim(p_idempotency_key)) not between 8 and 120 then
    raise exception 'idempotency_key_required';
  end if;
  if not exists (
    select 1 from public.students s
    where s.id = p_student_id and s.school_id = v_school_id
  ) then
    raise exception 'student_not_found';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(v_school_id::text || ':' || p_student_id::text, 303)
  );

  -- Rejeu idempotent : même clé = mêmes affectations, aucune double écriture.
  if exists (
    select 1 from public.student_credit_ledger l
    where l.school_id = v_school_id
      and l.idempotency_key like 'apply:' || p_idempotency_key || ':%'
  ) then
    return query
      select l.fee_id, l.amount_gnf, 0
      from public.student_credit_ledger l
      where l.school_id = v_school_id
        and l.idempotency_key like 'apply:' || p_idempotency_key || ':%';
    return;
  end if;

  v_balance := private.student_credit_balance(v_school_id, p_student_id);
  if v_balance <= 0 then
    return;
  end if;

  for v_obligation in
    select
      f.id as fee_id,
      f.montant_gnf
        - coalesce((
            select sum(p.montant_gnf) from public.payments p
            where p.school_id = v_school_id
              and p.student_id = p_student_id
              and p.fee_id = f.id
              and p.validation_status in ('validated', 'legacy')
          ), 0)
        - coalesce((
            select sum(l.amount_gnf) from public.student_credit_ledger l
            where l.school_id = v_school_id
              and l.student_id = p_student_id
              and l.fee_id = f.id
              and l.entry_type = 'credit_applied'
          ), 0) as due_gnf
    from public.fees f
    join public.students s on s.id = p_student_id and s.classe_id = f.classe_id
    where f.school_id = v_school_id
    order by f.echeance nulls last, f.created_at, f.id
  loop
    exit when v_balance <= 0;
    if v_obligation.due_gnf <= 0 then
      continue;
    end if;
    v_applied := least(v_balance, v_obligation.due_gnf);
    insert into public.student_credit_ledger (
      school_id, student_id, entry_type, amount_gnf,
      fee_id, idempotency_key, created_by
    ) values (
      v_school_id, p_student_id, 'credit_applied', v_applied,
      v_obligation.fee_id,
      'apply:' || p_idempotency_key || ':' || v_obligation.fee_id::text,
      (select auth.uid())
    );
    v_balance := v_balance - v_applied;
    fee_id := v_obligation.fee_id;
    applied_gnf := v_applied;
    remaining_due_gnf := v_obligation.due_gnf - v_applied;
    return next;
  end loop;
end;
$$;

revoke all on function public.apply_student_credit(uuid, text)
  from public, anon;
grant execute on function public.apply_student_credit(uuid, text)
  to authenticated;

commit;
