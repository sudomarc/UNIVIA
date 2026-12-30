-- UNIVIA — Expiration du crédit étudiant en fin d'année scolaire (#303).
-- Décision Patrick du 2026-12-30 : le crédit expire à la fin de l'année
-- scolaire où il a été créé. Migration additive, application Production
-- uniquement après autorisation explicite, sauvegarde vérifiée, plan de
-- retour et revue humaine (#130). Aucune donnée réelle n'est touchée ici.
--
-- Modèle : chaque lot (credit_created / correction) porte academic_year_id
-- et expires_on = academic_years.end_date de l'année en cours. Le lot est
-- utilisable jusqu'à expires_on inclus ; le reliquat est ensuite soldé par
-- une écriture credit_expired idempotente (clé expire:<id du lot>). Les
-- lots historiques sans expires_on n'expirent pas rétroactivement.
-- La consommation est imputée FIFO sur les lots expirant le plus tôt,
-- comme src/lib/student-credit.ts (creditLots).

begin;

alter table public.student_credit_ledger
  add column if not exists academic_year_id uuid
    references public.academic_years(id) on delete restrict,
  add column if not exists expires_on date;

alter table public.student_credit_ledger
  drop constraint if exists student_credit_ledger_entry_type_check;
alter table public.student_credit_ledger
  add constraint student_credit_ledger_entry_type_check
  check (entry_type in (
    'credit_created', 'credit_applied', 'credit_cancelled',
    'credit_expired', 'correction'
  ));

create index if not exists student_credit_ledger_expiry_idx
  on public.student_credit_ledger (school_id, student_id, expires_on)
  where expires_on is not null;

-- Année scolaire en cours d'un établissement : is_current d'abord, sinon
-- l'année contenant la date du jour. Null si aucune n'est configurée :
-- aucune date d'expiration n'est inventée dans ce cas.
create or replace function private.current_academic_year(p_school_id uuid)
returns table (id uuid, end_date date)
language sql
stable
security definer
set search_path = ''
as $$
  select ay.id, ay.end_date
  from public.academic_years ay
  where ay.school_id = p_school_id
    and (ay.is_current or current_date between ay.start_date and ay.end_date)
  order by ay.is_current desc, ay.end_date desc
  limit 1
$$;

revoke all on function private.current_academic_year(uuid)
  from public, anon, authenticated;

-- Solde des lots expirés d'un étudiant. Appelée sous le verrou par
-- étudiant (apply/expire) : jamais exposée directement.
create or replace function private.expire_student_credit_lots(
  p_school_id uuid,
  p_student_id uuid,
  p_created_by uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_consumption integer;
  v_lot record;
  v_consumed integer;
  v_remaining integer;
  v_expired integer := 0;
  v_inserted integer;
begin
  select coalesce(sum(amount_gnf), 0)::integer into v_consumption
  from public.student_credit_ledger
  where school_id = p_school_id
    and student_id = p_student_id
    and entry_type in ('credit_applied', 'credit_cancelled', 'credit_expired');

  for v_lot in
    select id, amount_gnf, academic_year_id, expires_on
    from public.student_credit_ledger
    where school_id = p_school_id
      and student_id = p_student_id
      and entry_type in ('credit_created', 'correction')
    order by expires_on nulls last, created_at, id
  loop
    v_consumed := least(v_lot.amount_gnf, greatest(0, v_consumption));
    v_consumption := v_consumption - v_consumed;
    v_remaining := v_lot.amount_gnf - v_consumed;
    if v_lot.expires_on is not null
       and v_lot.expires_on < current_date
       and v_remaining > 0 then
      insert into public.student_credit_ledger (
        school_id, student_id, entry_type, amount_gnf,
        academic_year_id, expires_on, idempotency_key, reason, created_by
      ) values (
        p_school_id, p_student_id, 'credit_expired', v_remaining,
        v_lot.academic_year_id, v_lot.expires_on,
        'expire:' || v_lot.id::text,
        'Expiration fin d''année scolaire (décision Patrick 2026-12-30)',
        p_created_by
      )
      on conflict (school_id, idempotency_key) do nothing;
      get diagnostics v_inserted = row_count;
      if v_inserted > 0 then
        v_expired := v_expired + v_remaining;
      end if;
    end if;
  end loop;

  return v_expired;
end;
$$;

revoke all on function private.expire_student_credit_lots(uuid, uuid, uuid)
  from public, anon, authenticated;

-- Expiration explicite par la comptabilité (clôture d'année) : idempotente,
-- un second appel retourne 0 sans nouvelle écriture.
create or replace function public.expire_student_credit(
  p_student_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_school_id uuid := (select private.current_school_id());
begin
  if (select private.current_school_role()) <> 'accountant' then
    raise exception 'accountant_required';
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

  return private.expire_student_credit_lots(
    v_school_id, p_student_id, (select auth.uid())
  );
end;
$$;

revoke all on function public.expire_student_credit(uuid)
  from public, anon;
grant execute on function public.expire_student_credit(uuid)
  to authenticated;

-- Création du trop-perçu : même contrat que 20261227000001, plus le
-- rattachement à l'année scolaire en cours et sa date de fin.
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
  v_academic_year record;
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

  select * into v_academic_year
  from private.current_academic_year(v_school_id);

  insert into public.student_credit_ledger (
    school_id, student_id, entry_type, amount_gnf,
    payment_id, fee_id, academic_year_id, expires_on,
    idempotency_key, created_by
  ) values (
    v_school_id, v_payment.student_id, 'credit_created', v_overpayment,
    v_payment.id, v_payment.fee_id,
    v_academic_year.id, v_academic_year.end_date,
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

-- Affectation automatique : même contrat que 20261227000001, mais les
-- lots expirés sont soldés avant le calcul du solde, sous le même verrou :
-- un crédit d'une année scolaire terminée ne peut jamais être affecté,
-- même si la clôture explicite n'a pas encore été lancée.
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

  perform private.expire_student_credit_lots(
    v_school_id, p_student_id, (select auth.uid())
  );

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
