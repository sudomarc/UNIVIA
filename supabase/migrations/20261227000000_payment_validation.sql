-- UNIVIA — Validation comptable explicite des paiements étudiants (#302).
-- Migration additive : ne réécrit aucune migration historique.
-- Application Production uniquement après autorisation explicite,
-- sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Décision produit : tout paiement, quel que soit le moyen, reste en attente
-- jusqu'à validation manuelle par la comptabilité. Les lignes historiques
-- sont marquées 'legacy' : elles continuent de compter dans les encaissés
-- (aucune requalification arbitraire en 'validated'), mais ne donnent pas
-- droit à un reçu tant qu'elles n'ont pas été revues explicitement.

begin;

-- 1. Cycle d'état explicite sur payments.
alter table public.payments
  add column if not exists validation_status text not null default 'pending',
  add column if not exists recorded_by uuid references auth.users(id) on delete set null,
  add column if not exists validated_by uuid references auth.users(id) on delete set null,
  add column if not exists validated_at timestamptz,
  add column if not exists rejection_reason text,
  add column if not exists idempotency_key uuid;

-- Backfill justifié : les lignes antérieures à ce workflow n'ont jamais été
-- validées explicitement ; 'legacy' le dit sans les exclure des totaux.
update public.payments
set validation_status = 'legacy'
where validation_status = 'pending'
  and validated_by is null
  and validated_at is null
  and created_at < now();

alter table public.payments
  drop constraint if exists payments_validation_status_check;
alter table public.payments
  add constraint payments_validation_status_check
  check (validation_status in ('pending', 'validated', 'rejected', 'legacy'));

alter table public.payments
  drop constraint if exists payments_validation_decision_check;
alter table public.payments
  add constraint payments_validation_decision_check
  check (
    (validation_status in ('pending', 'legacy')
      and validated_by is null and validated_at is null
      and rejection_reason is null)
    or (validation_status = 'validated'
      and validated_by is not null and validated_at is not null
      and rejection_reason is null)
    or (validation_status = 'rejected'
      and validated_by is not null and validated_at is not null
      and rejection_reason is not null
      and length(btrim(rejection_reason)) between 3 and 500)
  );

-- Idempotence technique : un retry avec la même clé ne crée pas de doublon.
create unique index if not exists payments_idempotency_uidx
  on public.payments (school_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists payments_validation_status_idx
  on public.payments (school_id, validation_status);

-- 2. Transitions gardées côté base : pending/legacy -> validated/rejected,
--    états terminaux ensuite. Toute autre transition est refusée, y compris
--    via un client direct contourant l'API.
create or replace function private.guard_payment_validation_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.validation_status not in ('pending', 'legacy') then
      raise exception 'payment_must_start_pending';
    end if;
    return new;
  end if;

  if new.validation_status is distinct from old.validation_status then
    if old.validation_status not in ('pending', 'legacy')
       or new.validation_status not in ('validated', 'rejected') then
      raise exception 'payment_validation_transition_forbidden';
    end if;
    if new.validated_by is null then
      raise exception 'payment_validation_actor_required';
    end if;
    new.validated_at := coalesce(new.validated_at, now());
    if new.validation_status = 'rejected'
       and (new.rejection_reason is null
            or length(btrim(new.rejection_reason)) < 3) then
      raise exception 'payment_rejection_reason_required';
    end if;
    insert into public.audit_logs (
      actor_id, actor_role, action, entity_table, entity_id,
      old_data, new_data, reason
    ) values (
      new.validated_by,
      (select private.current_school_role()),
      'UPDATE',
      'payments',
      new.id,
      jsonb_build_object('validation_status', old.validation_status),
      jsonb_build_object('validation_status', new.validation_status),
      new.rejection_reason
    );
  end if;
  return new;
end;
$$;

revoke all on function private.guard_payment_validation_transition()
  from public, anon, authenticated;

drop trigger if exists payments_guard_validation_transition on public.payments;
create trigger payments_guard_validation_transition
  before insert or update of validation_status on public.payments
  for each row execute function private.guard_payment_validation_transition();

-- 3. Registre des reçus : émis uniquement après validation, référence unique,
--    empreinte du contenu, réémissions historisées (jamais d'écrasement).
create table if not exists public.payment_receipts (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  payment_id uuid not null references public.payments(id) on delete restrict,
  reference text not null unique
    check (length(btrim(reference)) between 8 and 80),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  version integer not null default 1 check (version > 0),
  supersedes_id uuid references public.payment_receipts(id) on delete restrict,
  issued_by uuid not null references auth.users(id) on delete restrict,
  issued_at timestamptz not null default now(),
  unique (payment_id, version)
);

create index if not exists payment_receipts_school_idx
  on public.payment_receipts (school_id, issued_at desc);
create index if not exists payment_receipts_payment_idx
  on public.payment_receipts (payment_id);

alter table public.payment_receipts enable row level security;
revoke all on public.payment_receipts from anon, authenticated;
grant select, insert on public.payment_receipts to authenticated;
grant all on public.payment_receipts to service_role;

drop policy if exists "accountant manage payment receipts"
  on public.payment_receipts;
create policy "accountant manage payment receipts"
  on public.payment_receipts
  for all to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'accountant'
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'accountant'
  );

-- Un reçu ne peut exister que pour un paiement validé du même établissement.
create or replace function private.guard_payment_receipt_issuance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.payments p
    where p.id = new.payment_id
      and p.school_id = new.school_id
      and p.validation_status = 'validated'
  ) then
    raise exception 'receipt_requires_validated_payment';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_payment_receipt_issuance()
  from public, anon, authenticated;

drop trigger if exists payment_receipts_guard_issuance
  on public.payment_receipts;
create trigger payment_receipts_guard_issuance
  before insert on public.payment_receipts
  for each row execute function private.guard_payment_receipt_issuance();

-- 4. RLS payments : seule la comptabilité lit/écrit le détail financier
--    étudiant (DEC-013). Remplace toute policy permissive héritée, y compris
--    celle réécrite par 20261221000000 avec director/admin.
do $$
declare
  p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'payments'
  loop
    execute format('drop policy if exists %I on public.payments', p.policyname);
  end loop;
end
$$;

create policy "accountant manage payments" on public.payments
  for all to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'accountant'
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'accountant'
  );

commit;
