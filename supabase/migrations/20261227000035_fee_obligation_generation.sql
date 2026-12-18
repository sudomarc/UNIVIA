-- UNIVIA — Génération idempotente des obligations depuis la grille publiée
-- (#312). Migration additive. Application Production uniquement après
-- autorisation explicite, sauvegarde vérifiée, plan de retour et revue
-- humaine (#130).
--
-- Une obligation = une ligne `fees` par ligne de grille publiée et par
-- classe représentée par les inscriptions administratives validées/actives
-- de la formation et de l'année. Le tarif, la catégorie et l'échéance sont
-- figés à la création ; un rejeu ne crée aucun doublon (index unique) et
-- ne modifie jamais une obligation existante, même si une nouvelle version
-- de grille est publiée ensuite.

begin;

-- Idempotence : au plus une obligation générée par ligne de grille et classe.
create unique index if not exists fees_generated_obligation_uidx
  on public.fees (school_id, fee_schedule_item_id, classe_id)
  where fee_schedule_item_id is not null;

-- Journal de génération : rapport daté et attribué, jamais modifiable par
-- les rôles applicatifs (insertion uniquement par la RPC ci-dessous).
create table if not exists public.fee_schedule_generation_runs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  fee_schedule_id uuid not null
    references public.fee_schedules(id) on delete restrict,
  generated_by uuid references auth.users(id) on delete set null,
  item_count integer not null check (item_count >= 0),
  class_count integer not null check (class_count >= 0),
  student_count integer not null check (student_count >= 0),
  created_count integer not null check (created_count >= 0),
  existing_count integer not null check (existing_count >= 0),
  skipped_enrollment_count integer not null
    check (skipped_enrollment_count >= 0),
  created_at timestamptz not null default now()
);

create index if not exists fee_schedule_generation_runs_school_idx
  on public.fee_schedule_generation_runs (school_id, created_at desc);

alter table public.fee_schedule_generation_runs enable row level security;
revoke all on public.fee_schedule_generation_runs from anon, authenticated;
grant select on public.fee_schedule_generation_runs to authenticated;
grant all on public.fee_schedule_generation_runs to service_role;

drop policy if exists "finance read fee generation runs"
  on public.fee_schedule_generation_runs;
create policy "finance read fee generation runs"
  on public.fee_schedule_generation_runs
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'accountant')
  );

-- Génération atomique. SECURITY DEFINER car le comptable ne peut pas
-- insérer librement dans `fees` (policy historique director/admin/
-- registrar) : la fonction revérifie tenant et rôle, ne lit que la grille
-- publiée du tenant courant et n'écrit que les obligations figées.
create or replace function public.generate_fee_schedule_obligations(
  p_schedule_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_school_id uuid := (select private.current_school_id());
  v_role text := (select private.current_school_role());
  v_schedule public.fee_schedules%rowtype;
  v_year_label text;
  v_is_demo boolean;
  v_item_count integer := 0;
  v_class_count integer := 0;
  v_student_count integer := 0;
  v_skipped integer := 0;
  v_created integer := 0;
  v_expected integer := 0;
  v_run_id uuid;
begin
  if auth.uid() is null or v_school_id is null
     or v_role not in ('director', 'admin', 'accountant') then
    raise exception 'fee_obligation_generation_forbidden';
  end if;

  select s.* into v_schedule
  from public.fee_schedules s
  where s.id = p_schedule_id
    and s.school_id = v_school_id
  for update;
  if not found then
    raise exception 'fee_schedule_not_found';
  end if;
  if v_schedule.status <> 'published' then
    raise exception 'fee_schedule_not_published';
  end if;

  select y.label into v_year_label
  from public.academic_years y
  where y.id = v_schedule.academic_year_id
    and y.school_id = v_school_id;
  if v_year_label is null then
    raise exception 'fee_schedule_not_found';
  end if;

  select sc.is_demo into v_is_demo
  from public.schools sc
  where sc.id = v_school_id;

  select count(*) into v_item_count
  from public.fee_schedule_items i
  where i.fee_schedule_id = v_schedule.id
    and i.school_id = v_school_id;
  if v_item_count = 0 then
    raise exception 'fee_schedule_empty';
  end if;

  -- Inscriptions de la formation/année écartées : statut non validé/actif,
  -- élève archivé ou d'un autre tenant, classe archivée/autre tenant ou
  -- incohérence démo. Elles sont comptées dans le rapport, jamais devinées.
  select count(*) into v_skipped
  from public.administrative_enrollments e
  join public.students st on st.id = e.student_id
  left join public.classes c on c.id = st.classe_id
  where e.school_id = v_school_id
    and e.program_id = v_schedule.program_id
    and e.academic_year_id = v_schedule.academic_year_id
    and (
      e.status not in ('validated', 'active')
      or st.school_id <> v_school_id
      or st.archived_at is not null
      or st.is_demo is distinct from v_is_demo
      or c.id is null
      or c.school_id <> v_school_id
      or c.archived_at is not null
      or c.is_demo is distinct from v_is_demo
    );

  with eligible as (
    select distinct st.id as student_id, st.classe_id
    from public.administrative_enrollments e
    join public.students st
      on st.id = e.student_id
     and st.school_id = v_school_id
     and st.archived_at is null
     and st.is_demo is not distinct from v_is_demo
    join public.classes c
      on c.id = st.classe_id
     and c.school_id = v_school_id
     and c.archived_at is null
     and c.is_demo is not distinct from v_is_demo
    where e.school_id = v_school_id
      and e.program_id = v_schedule.program_id
      and e.academic_year_id = v_schedule.academic_year_id
      and e.status in ('validated', 'active')
  )
  select count(distinct student_id), count(distinct classe_id)
    into v_student_count, v_class_count
  from eligible;

  v_expected := v_item_count * v_class_count;

  with eligible_classes as (
    select distinct st.classe_id
    from public.administrative_enrollments e
    join public.students st
      on st.id = e.student_id
     and st.school_id = v_school_id
     and st.archived_at is null
     and st.is_demo is not distinct from v_is_demo
    join public.classes c
      on c.id = st.classe_id
     and c.school_id = v_school_id
     and c.archived_at is null
     and c.is_demo is not distinct from v_is_demo
    where e.school_id = v_school_id
      and e.program_id = v_schedule.program_id
      and e.academic_year_id = v_schedule.academic_year_id
      and e.status in ('validated', 'active')
  ),
  inserted as (
    insert into public.fees (
      school_id, classe_id, libelle, annee_scolaire, montant_gnf,
      echeance, program_id, fee_schedule_item_id, category
    )
    select
      v_school_id,
      ec.classe_id,
      i.libelle,
      v_year_label,
      i.montant_gnf,
      i.echeance,
      v_schedule.program_id,
      i.id,
      i.category
    from public.fee_schedule_items i
    cross join eligible_classes ec
    where i.fee_schedule_id = v_schedule.id
      and i.school_id = v_school_id
    on conflict (school_id, fee_schedule_item_id, classe_id)
      where fee_schedule_item_id is not null
      do nothing
    returning id
  )
  select count(*) into v_created from inserted;

  insert into public.fee_schedule_generation_runs (
    school_id, fee_schedule_id, generated_by, item_count, class_count,
    student_count, created_count, existing_count, skipped_enrollment_count
  ) values (
    v_school_id, v_schedule.id, auth.uid(), v_item_count, v_class_count,
    v_student_count, v_created, v_expected - v_created, v_skipped
  )
  returning id into v_run_id;

  return jsonb_build_object(
    'run_id', v_run_id,
    'fee_schedule_id', v_schedule.id,
    'version', v_schedule.version,
    'academic_year', v_year_label,
    'item_count', v_item_count,
    'class_count', v_class_count,
    'student_count', v_student_count,
    'expected_count', v_expected,
    'created_count', v_created,
    'existing_count', v_expected - v_created,
    'skipped_enrollment_count', v_skipped,
    'generated_at', now()
  );
end;
$$;

revoke all on function public.generate_fee_schedule_obligations(uuid)
  from public, anon;
grant execute on function public.generate_fee_schedule_obligations(uuid)
  to authenticated;

commit;
