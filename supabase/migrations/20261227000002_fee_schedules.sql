-- UNIVIA — Barèmes de frais par formation et année académique (#312).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Grille versionnée par formation (programs) et année (academic_years) :
-- brouillon modifiable, publiée immuable, archivée à la publication d'une
-- nouvelle version. Les obligations existantes (fees) gardent leur tarif
-- figé ; fees.category alimente la priorité du crédit étudiant (#303).

begin;

create table if not exists public.fee_schedules (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  program_id uuid not null references public.programs(id) on delete restrict,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  version integer not null check (version > 0),
  status text not null default 'draft'
    check (status in ('draft', 'published', 'archived')),
  effective_from date,
  effective_to date,
  created_by uuid references auth.users(id) on delete set null,
  published_by uuid references auth.users(id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, program_id, academic_year_id, version),
  check (effective_from is null or effective_to is null
    or effective_from <= effective_to),
  check (status <> 'published' or (published_by is not null and published_at is not null))
);

-- Une seule grille publiée active par formation et année.
create unique index if not exists fee_schedules_one_published_uidx
  on public.fee_schedules (school_id, program_id, academic_year_id)
  where status = 'published';
create index if not exists fee_schedules_school_idx
  on public.fee_schedules (school_id, academic_year_id);

create table if not exists public.fee_schedule_items (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  fee_schedule_id uuid not null references public.fee_schedules(id) on delete cascade,
  libelle text not null check (length(btrim(libelle)) between 2 and 120),
  category text not null check (category in ('mandatory', 'optional')),
  montant_gnf integer not null check (montant_gnf > 0),
  echeance date,
  created_at timestamptz not null default now(),
  unique (fee_schedule_id, libelle, category)
);

create index if not exists fee_schedule_items_schedule_idx
  on public.fee_schedule_items (fee_schedule_id);

-- Rattachement des obligations existantes, sans réécrire l'historique :
-- tarif figé sur fees, catégorie par défaut obligatoire (comportement
-- historique : tous les frais comptaient avant le crédit étudiant).
alter table public.fees
  add column if not exists program_id uuid references public.programs(id) on delete set null,
  add column if not exists fee_schedule_item_id uuid
    references public.fee_schedule_items(id) on delete set null,
  add column if not exists category text not null default 'mandatory';

alter table public.fees
  drop constraint if exists fees_category_check;
alter table public.fees
  add constraint fees_category_check
  check (category in ('mandatory', 'optional'));

create index if not exists fees_program_idx
  on public.fees (school_id, program_id) where program_id is not null;

alter table public.fee_schedules enable row level security;
alter table public.fee_schedule_items enable row level security;
revoke all on public.fee_schedules, public.fee_schedule_items
  from anon, authenticated;
grant select, insert, update, delete on public.fee_schedules to authenticated;
grant select, insert, update, delete on public.fee_schedule_items to authenticated;
grant all on public.fee_schedules, public.fee_schedule_items to service_role;

-- Configuration des barèmes : direction/administration. Comptabilité et
-- scolarité lisent la grille applicable, sans pouvoir la modifier.
drop policy if exists "leadership manage fee schedules" on public.fee_schedules;
create policy "leadership manage fee schedules" on public.fee_schedules
  for all to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin')
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin')
  );

drop policy if exists "staff read fee schedules" on public.fee_schedules;
create policy "staff read fee schedules" on public.fee_schedules
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'accountant', 'registrar')
  );

drop policy if exists "leadership manage fee schedule items"
  on public.fee_schedule_items;
create policy "leadership manage fee schedule items"
  on public.fee_schedule_items
  for all to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin')
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin')
  );

drop policy if exists "staff read fee schedule items"
  on public.fee_schedule_items;
create policy "staff read fee schedule items"
  on public.fee_schedule_items
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'accountant', 'registrar')
  );

-- Immuabilité après publication : pas de modification rétroactive.
create or replace function private.guard_fee_schedule_immutable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'fee_schedules' then
    if old.status = 'published' and new.status = 'archived'
       and new.program_id = old.program_id
       and new.academic_year_id = old.academic_year_id
       and new.version = old.version then
      return new;
    end if;
    if old.status <> 'draft' then
      raise exception 'fee_schedule_immutable_after_publication';
    end if;
    return new;
  end if;
  -- fee_schedule_items : modifiables uniquement tant que la grille est draft.
  if exists (
    select 1 from public.fee_schedules s
    where s.id = coalesce(old.fee_schedule_id, new.fee_schedule_id)
      and s.status <> 'draft'
  ) then
    raise exception 'fee_schedule_items_immutable_after_publication';
  end if;
  return coalesce(new, old);
end;
$$;

revoke all on function private.guard_fee_schedule_immutable()
  from public, anon, authenticated;

drop trigger if exists fee_schedules_immutable on public.fee_schedules;
create trigger fee_schedules_immutable
  before update or delete on public.fee_schedules
  for each row execute function private.guard_fee_schedule_immutable();

drop trigger if exists fee_schedule_items_immutable
  on public.fee_schedule_items;
create trigger fee_schedule_items_immutable
  before update or delete on public.fee_schedule_items
  for each row execute function private.guard_fee_schedule_immutable();

-- Publication atomique : archive la version publiée précédente, publie le
-- brouillon. Deux formations peuvent avoir des grilles différentes la même
-- année ; aucune obligation historique n'est touchée.
create or replace function public.publish_fee_schedule(p_schedule_id uuid)
returns public.fee_schedules
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_school_id uuid := (select private.current_school_id());
  v_schedule public.fee_schedules;
begin
  if (select private.current_school_role()) not in ('director', 'admin') then
    raise exception 'leadership_required';
  end if;

  select * into v_schedule from public.fee_schedules
  where id = p_schedule_id and school_id = v_school_id
  for update;
  if not found then
    raise exception 'fee_schedule_not_found';
  end if;
  if v_schedule.status <> 'draft' then
    raise exception 'fee_schedule_not_draft';
  end if;
  if not exists (
    select 1 from public.fee_schedule_items i
    where i.fee_schedule_id = p_schedule_id
  ) then
    raise exception 'fee_schedule_empty';
  end if;

  update public.fee_schedules
  set status = 'archived', updated_at = now()
  where school_id = v_school_id
    and program_id = v_schedule.program_id
    and academic_year_id = v_schedule.academic_year_id
    and status = 'published';

  update public.fee_schedules
  set status = 'published',
      published_by = (select auth.uid()),
      published_at = now(),
      updated_at = now()
  where id = p_schedule_id
  returning * into v_schedule;

  return v_schedule;
end;
$$;

revoke all on function public.publish_fee_schedule(uuid) from public, anon;
grant execute on function public.publish_fee_schedule(uuid) to authenticated;

-- Priorité du crédit étudiant (#303) : frais obligatoires avant facultatifs,
-- puis échéance. Remplace la version de 20261227000001.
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
