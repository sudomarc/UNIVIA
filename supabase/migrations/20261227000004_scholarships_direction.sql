-- UNIVIA — Bourses, réductions, exonérations : Direction seule (#314).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- La table scholarships (20261215000000) laissait admin décider aussi ;
-- DEC produit : seul le rôle director attribue/modifie/révoque, la
-- comptabilité applique et consulte le détail, la Direction ne consulte
-- pas le compte financier détaillé.

begin;

alter table public.scholarships
  add column if not exists kind text,
  add column if not exists program_id uuid references public.programs(id) on delete set null,
  add column if not exists academic_year_id uuid
    references public.academic_years(id) on delete set null,
  add column if not exists valid_from date,
  add column if not exists valid_to date,
  add column if not exists funder text,
  add column if not exists decided_by uuid references auth.users(id) on delete set null,
  add column if not exists decided_at timestamptz,
  add column if not exists revoked_by uuid references auth.users(id) on delete set null;

-- Correspondance historique : full = exonération totale, partial =
-- réduction en pourcentage, fee_specific = bourse sur frais précis.
update public.scholarships
set kind = case type
  when 'full' then 'exoneration'
  when 'partial' then 'reduction'
  else 'bourse'
end
where kind is null;

alter table public.scholarships
  alter column kind set default 'bourse';
alter table public.scholarships
  drop constraint if exists scholarships_kind_check;
alter table public.scholarships
  add constraint scholarships_kind_check
  check (kind in ('bourse', 'reduction', 'exoneration'));

alter table public.scholarships
  drop constraint if exists scholarships_validity_check;
alter table public.scholarships
  add constraint scholarships_validity_check
  check (valid_from is null or valid_to is null or valid_from <= valid_to);

-- Le pourcentage historique était borné 10-90 ; une exonération totale
-- vaut 100 et une petite réduction reste légitime.
alter table public.scholarships
  drop constraint if exists scholarships_percentage_check;
alter table public.scholarships
  add constraint scholarships_percentage_check
  check (percentage is null or (percentage > 0 and percentage <= 100));

-- Application comptable : exactement une fois par décision, étudiant et frais.
create table if not exists public.scholarship_applications (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  scholarship_id uuid not null references public.scholarships(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  fee_id uuid not null references public.fees(id) on delete restrict,
  initial_amount_gnf integer not null check (initial_amount_gnf >= 0),
  advantage_amount_gnf integer not null check (advantage_amount_gnf >= 0),
  remaining_amount_gnf integer not null check (remaining_amount_gnf >= 0),
  applied_by uuid not null references auth.users(id) on delete restrict,
  applied_at timestamptz not null default now(),
  check (initial_amount_gnf = advantage_amount_gnf + remaining_amount_gnf),
  unique (scholarship_id, student_id, fee_id)
);

create index if not exists scholarship_applications_school_idx
  on public.scholarship_applications (school_id, student_id);
create index if not exists scholarship_applications_fee_idx
  on public.scholarship_applications (fee_id);

alter table public.scholarship_applications enable row level security;
revoke all on public.scholarship_applications from anon, authenticated;
grant select, insert on public.scholarship_applications to authenticated;
grant all on public.scholarship_applications to service_role;

-- Décisions : director seul en écriture ; comptabilité lit pour appliquer.
do $$
declare
  p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'scholarships'
  loop
    execute format('drop policy if exists %I on public.scholarships', p.policyname);
  end loop;
end
$$;

create policy "director decide scholarships" on public.scholarships
  for all to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'director'
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'director'
  );

create policy "accountant read scholarships" on public.scholarships
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'accountant'
  );

-- Détail d'application : comptabilité seule (pas la Direction).
drop policy if exists "accountant manage scholarship applications"
  on public.scholarship_applications;
create policy "accountant manage scholarship applications"
  on public.scholarship_applications
  for all to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'accountant'
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'accountant'
  );

-- Décision non modifiable silencieusement : seuls statut active->revoked
-- (avec auteur/date) et expiration sont permis après création.
create or replace function private.guard_scholarship_decision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'scholarship_decision_not_deletable';
  end if;
  if new.kind is distinct from old.kind
     or new.percentage is distinct from old.percentage
     or new.amount_gnf is distinct from old.amount_gnf
     or new.student_id is distinct from old.student_id
     or new.fee_id is distinct from old.fee_id
     or new.valid_from is distinct from old.valid_from
     or new.valid_to is distinct from old.valid_to
     or new.reason is distinct from old.reason then
    raise exception 'scholarship_decision_immutable';
  end if;
  if new.status is distinct from old.status
     and not (old.status = 'active' and new.status in ('revoked', 'expired')) then
    raise exception 'scholarship_status_transition_forbidden';
  end if;
  if new.status = 'revoked' and old.status = 'active' then
    new.revoked_by := coalesce(new.revoked_by, (select auth.uid()));
    new.revoked_at := coalesce(new.revoked_at, now());
  end if;
  return new;
end;
$$;

revoke all on function private.guard_scholarship_decision()
  from public, anon, authenticated;

drop trigger if exists scholarships_guard_decision on public.scholarships;
create trigger scholarships_guard_decision
  before update or delete on public.scholarships
  for each row execute function private.guard_scholarship_decision();

-- L'avantage appliqué réduit le reste dû avant affectation du crédit (#303).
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
            select sum(a.advantage_amount_gnf)
            from public.scholarship_applications a
            where a.school_id = v_school_id
              and a.student_id = p_student_id
              and a.fee_id = f.id
          ), 0)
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
      f.echeance nulls last, f.created_at, f.id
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
