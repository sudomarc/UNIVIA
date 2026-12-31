-- #303: preserve the validated fee priority while applying student credit.
-- Mandatory fees are satisfied before optional fees, even when an optional
-- fee has an earlier due date.
begin;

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
  v_idempotency_prefix text;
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

  v_idempotency_prefix := 'apply:' || p_idempotency_key || ':';
  if exists (
    select 1 from public.student_credit_ledger l
    where l.school_id = v_school_id
      and l.student_id = p_student_id
      and left(l.idempotency_key, char_length(v_idempotency_prefix)) = v_idempotency_prefix
      and l.entry_type = 'credit_applied'
  ) then
    return query
      select
        l.fee_id,
        l.amount_gnf,
        greatest(
          coalesce(f.montant_gnf, 0)
          - coalesce((
              select sum(p.montant_gnf) from public.payments p
              where p.school_id = v_school_id
                and p.student_id = p_student_id
                and p.fee_id = l.fee_id
                and p.validation_status in ('validated', 'legacy')
            ), 0)
          - coalesce((
              select sum(applied.amount_gnf) from public.student_credit_ledger applied
              where applied.school_id = v_school_id
                and applied.student_id = p_student_id
                and applied.fee_id = l.fee_id
                and applied.entry_type = 'credit_applied'
            ), 0),
          0
        )::integer
      from public.student_credit_ledger l
      left join public.fees f
        on f.id = l.fee_id and f.school_id = v_school_id
      where l.school_id = v_school_id
        and l.student_id = p_student_id
        and left(l.idempotency_key, char_length(v_idempotency_prefix)) = v_idempotency_prefix
        and l.entry_type = 'credit_applied'
      order by l.created_at, l.id;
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
    order by
      case when f.category = 'mandatory' then 0 else 1 end,
      f.echeance nulls last,
      f.created_at,
      f.id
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
      v_idempotency_prefix || v_obligation.fee_id::text,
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
