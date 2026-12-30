-- UNIVIA — Corrections traçables du bloc métier (#314, #313).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- #314 : modifier une décision de bourse crée une nouvelle révision
-- (supersedes/superseded_by, motif de modification) ; l'ancienne passe
-- `superseded` et reste lisible. Une décision déjà appliquée par la
-- comptabilité ne se modifie plus (régularisation par le crédit #303).
-- #313 : modifier un échéancier crée une nouvelle révision du plan sur
-- le reste dû exact ; annuler passe les versements en attente à
-- `cancelled`. Historique append-only, aucune suppression.

begin;

-- ---------------------------------------------------------------------------
-- #314 Bourses : révision de décision
-- ---------------------------------------------------------------------------

alter table public.scholarships
  add column if not exists revision integer not null default 1
    check (revision > 0),
  add column if not exists supersedes_id uuid
    references public.scholarships(id) on delete restrict,
  add column if not exists superseded_by_id uuid
    references public.scholarships(id) on delete restrict,
  add column if not exists modification_reason text
    check (modification_reason is null
      or length(btrim(modification_reason)) between 3 and 500);

alter table public.scholarships
  drop constraint if exists scholarships_status_check;
alter table public.scholarships
  add constraint scholarships_status_check
  check (status in ('active', 'revoked', 'expired', 'superseded'));

-- Garde renforcée : aucun champ de décision ne change après création ;
-- seules les transitions active -> revoked/expired/superseded (avec
-- auteur/date ou révision remplaçante) sont permises.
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
  if new.school_id is distinct from old.school_id
     or new.kind is distinct from old.kind
     or new.type is distinct from old.type
     or new.percentage is distinct from old.percentage
     or new.amount_gnf is distinct from old.amount_gnf
     or new.student_id is distinct from old.student_id
     or new.fee_id is distinct from old.fee_id
     or new.program_id is distinct from old.program_id
     or new.academic_year_id is distinct from old.academic_year_id
     or new.valid_from is distinct from old.valid_from
     or new.valid_to is distinct from old.valid_to
     or new.funder is distinct from old.funder
     or new.reason is distinct from old.reason
     or new.decided_by is distinct from old.decided_by
     or new.decided_at is distinct from old.decided_at
     or new.revision is distinct from old.revision
     or new.supersedes_id is distinct from old.supersedes_id
     or new.modification_reason is distinct from old.modification_reason then
    raise exception 'scholarship_decision_immutable';
  end if;
  if new.superseded_by_id is distinct from old.superseded_by_id
     and not (old.superseded_by_id is null
              and old.status = 'active' and new.status = 'superseded') then
    raise exception 'scholarship_decision_immutable';
  end if;
  if new.status is distinct from old.status
     and not (old.status = 'active'
              and new.status in ('revoked', 'expired', 'superseded')) then
    raise exception 'scholarship_status_transition_forbidden';
  end if;
  if new.status = 'superseded' and old.status = 'active'
     and new.superseded_by_id is null then
    raise exception 'scholarship_superseding_revision_required';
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

create or replace function public.modify_scholarship_decision(
  p_scholarship_id uuid,
  p_kind text,
  p_percentage numeric,
  p_amount_gnf integer,
  p_reason text,
  p_modification_reason text,
  p_valid_from date,
  p_valid_to date,
  p_funder text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_school_id uuid := (select private.current_school_id());
  v_old public.scholarships%rowtype;
  v_new public.scholarships%rowtype;
begin
  if (select private.current_school_role()) <> 'director'
     or v_school_id is null or (select auth.uid()) is null then
    raise exception 'permission_direction_requise';
  end if;
  if p_kind not in ('bourse', 'reduction', 'exoneration')
     or (p_percentage is null) = (p_amount_gnf is null)
     or (p_percentage is not null and (p_percentage <= 0 or p_percentage > 100))
     or (p_amount_gnf is not null and p_amount_gnf <= 0)
     or length(btrim(coalesce(p_reason, ''))) not between 3 and 500
     or length(btrim(coalesce(p_modification_reason, ''))) not between 3 and 500
     or (p_valid_from is not null and p_valid_to is not null
         and p_valid_from > p_valid_to) then
    raise exception 'decision_avantage_invalide';
  end if;

  select * into v_old
  from public.scholarships s
  where s.id = p_scholarship_id and s.school_id = v_school_id
  for update;
  if not found then
    raise exception 'avantage_introuvable';
  end if;
  if v_old.status <> 'active' then
    raise exception 'avantage_non_actif';
  end if;
  if exists (
    select 1 from public.scholarship_applications a
    where a.scholarship_id = v_old.id and a.school_id = v_school_id
  ) then
    raise exception 'avantage_deja_applique_modification_refusee';
  end if;

  insert into public.scholarships (
    school_id, student_id, kind, type, percentage, amount_gnf, fee_id,
    program_id, academic_year_id, valid_from, valid_to, funder, status,
    reason, issued_by, decided_by, decided_at, revision, supersedes_id,
    modification_reason
  ) values (
    v_school_id, v_old.student_id, p_kind,
    case when p_percentage = 100 then 'full'
         when p_percentage is not null then 'partial'
         else 'fee_specific' end,
    p_percentage, p_amount_gnf, v_old.fee_id, v_old.program_id,
    v_old.academic_year_id, p_valid_from, p_valid_to,
    nullif(btrim(coalesce(p_funder, '')), ''), 'active',
    btrim(p_reason), (select auth.uid()), (select auth.uid()), now(),
    v_old.revision + 1, v_old.id, btrim(p_modification_reason)
  )
  returning * into v_new;

  update public.scholarships
  set status = 'superseded', superseded_by_id = v_new.id
  where id = v_old.id;

  return to_jsonb(v_new);
end;
$$;

revoke all on function public.modify_scholarship_decision(
  uuid, text, numeric, integer, text, text, date, date, text
) from public, anon;
grant execute on function public.modify_scholarship_decision(
  uuid, text, numeric, integer, text, text, date, date, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- #313 Échéanciers : révision / annulation traçables
-- ---------------------------------------------------------------------------

alter table public.installments
  add column if not exists plan_revision integer not null default 1
    check (plan_revision > 0),
  add column if not exists change_reason text
    check (change_reason is null
      or length(btrim(change_reason)) between 3 and 500),
  add column if not exists changed_by uuid
    references auth.users(id) on delete set null,
  add column if not exists changed_at timestamptz;

alter table public.installments
  drop constraint if exists installments_status_check;
alter table public.installments
  add constraint installments_status_check
  check (status in ('pending', 'paid', 'cancelled', 'superseded'));

-- L'unicité historique empêchait toute révision : unicité par révision,
-- plus un seul versement en attente par numéro pour un couple donné.
drop index if exists public.installments_student_plan_uidx;
create unique index if not exists installments_student_revision_uidx
  on public.installments
    (school_id, fee_id, student_id, plan_revision, installment_number)
  where student_id is not null;
create unique index if not exists installments_student_pending_uidx
  on public.installments (school_id, fee_id, student_id, installment_number)
  where student_id is not null and status = 'pending';

create table if not exists public.installment_plan_changes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  fee_id uuid not null references public.fees(id) on delete restrict,
  action text not null check (action in ('modify', 'cancel')),
  reason text not null check (length(btrim(reason)) between 3 and 500),
  actor_id uuid not null references auth.users(id) on delete restrict,
  previous_revision integer not null check (previous_revision > 0),
  new_revision integer check (new_revision is null or new_revision > 0),
  previous_entries jsonb not null,
  new_entries jsonb,
  created_at timestamptz not null default now()
);

create index if not exists installment_plan_changes_school_idx
  on public.installment_plan_changes (school_id, student_id, fee_id, created_at desc);

alter table public.installment_plan_changes enable row level security;
revoke all on public.installment_plan_changes from anon, authenticated;
grant select, insert on public.installment_plan_changes to authenticated;
grant all on public.installment_plan_changes to service_role;

drop policy if exists "accountant read installment plan changes"
  on public.installment_plan_changes;
create policy "accountant read installment plan changes"
  on public.installment_plan_changes
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'accountant'
  );

drop policy if exists "accountant append installment plan changes"
  on public.installment_plan_changes;
create policy "accountant append installment plan changes"
  on public.installment_plan_changes
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'accountant'
    and actor_id = (select auth.uid())
  );

-- Versements immuables : seuls les statuts pending -> paid/cancelled/
-- superseded (avec motif/auteur pour cancelled/superseded) sont permis.
create or replace function private.guard_installment_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'installment_entry_not_deletable';
  end if;
  if new.school_id is distinct from old.school_id
     or new.student_id is distinct from old.student_id
     or new.fee_id is distinct from old.fee_id
     or new.installment_number is distinct from old.installment_number
     or new.total_installments is distinct from old.total_installments
     or new.amount_gnf is distinct from old.amount_gnf
     or new.due_date is distinct from old.due_date
     or new.plan_revision is distinct from old.plan_revision then
    raise exception 'installment_entry_immutable';
  end if;
  if new.status is distinct from old.status then
    if not (old.status = 'pending'
            and new.status in ('paid', 'cancelled', 'superseded')) then
      raise exception 'installment_status_transition_forbidden';
    end if;
    if new.status in ('cancelled', 'superseded')
       and (new.change_reason is null or new.changed_by is null) then
      raise exception 'installment_change_trace_required';
    end if;
    new.changed_at := coalesce(new.changed_at, now());
  end if;
  return new;
end;
$$;

revoke all on function private.guard_installment_entry()
  from public, anon, authenticated;

drop trigger if exists installments_guard_entry on public.installments;
create trigger installments_guard_entry
  before update or delete on public.installments
  for each row execute function private.guard_installment_entry();

create or replace function public.modify_installment_plan(
  p_student_id uuid,
  p_fee_id uuid,
  p_count integer,
  p_first_due_date date,
  p_interval_days integer,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_school_id uuid := (select private.current_school_id());
  v_fee_amount integer;
  v_coverage integer;
  v_remaining integer;
  v_previous_revision integer;
  v_new_revision integer;
  v_previous_entries jsonb;
  v_new_entries jsonb;
  v_base integer;
  v_remainder integer;
  v_index integer;
begin
  if (select private.current_school_role()) <> 'accountant'
     or v_school_id is null or (select auth.uid()) is null then
    raise exception 'permission_finance_requise';
  end if;
  if p_count is null or p_count < 1 or p_count > 24
     or p_interval_days is null or p_interval_days < 1 or p_interval_days > 366
     or p_first_due_date is null
     or length(btrim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'champs_invalides';
  end if;

  select f.montant_gnf into v_fee_amount
  from public.fees f
  where f.id = p_fee_id and f.school_id = v_school_id;
  if not found or not exists (
    select 1 from public.students s
    where s.id = p_student_id and s.school_id = v_school_id
  ) then
    raise exception 'echeancier_introuvable';
  end if;

  -- Verrouille les versements du couple pour sérialiser les révisions.
  perform 1 from public.installments i
  where i.school_id = v_school_id and i.student_id = p_student_id
    and i.fee_id = p_fee_id
  for update;

  select max(i.plan_revision) into v_previous_revision
  from public.installments i
  where i.school_id = v_school_id and i.student_id = p_student_id
    and i.fee_id = p_fee_id and i.status = 'pending';
  if v_previous_revision is null then
    raise exception 'echeancier_introuvable';
  end if;

  select coalesce(jsonb_agg(to_jsonb(i) order by i.installment_number), '[]'::jsonb)
  into v_previous_entries
  from public.installments i
  where i.school_id = v_school_id and i.student_id = p_student_id
    and i.fee_id = p_fee_id and i.status = 'pending';

  -- Couverture validée uniquement (#302) : pending/rejected ne comptent pas.
  v_coverage :=
    coalesce((select sum(p.montant_gnf) from public.payments p
              where p.school_id = v_school_id and p.student_id = p_student_id
                and p.fee_id = p_fee_id
                and p.validation_status in ('validated', 'legacy')), 0)
    + coalesce((select sum(a.advantage_amount_gnf)
                from public.scholarship_applications a
                where a.school_id = v_school_id and a.student_id = p_student_id
                  and a.fee_id = p_fee_id), 0)
    + coalesce((select sum(l.amount_gnf) from public.student_credit_ledger l
                where l.school_id = v_school_id and l.student_id = p_student_id
                  and l.fee_id = p_fee_id
                  and l.entry_type = 'credit_applied'), 0);
  v_remaining := v_fee_amount - v_coverage;
  if v_remaining <= 0 then
    raise exception 'echeancier_solde';
  end if;
  if v_remaining < p_count then
    raise exception 'montant_echeancier_invalide';
  end if;

  select coalesce(max(i.plan_revision), 0) + 1 into v_new_revision
  from public.installments i
  where i.school_id = v_school_id and i.student_id = p_student_id
    and i.fee_id = p_fee_id;

  update public.installments
  set status = 'superseded', change_reason = btrim(p_reason),
      changed_by = (select auth.uid()), changed_at = now()
  where school_id = v_school_id and student_id = p_student_id
    and fee_id = p_fee_id and status = 'pending';

  v_base := v_remaining / p_count;
  v_remainder := v_remaining - v_base * p_count;
  for v_index in 0 .. p_count - 1 loop
    insert into public.installments (
      school_id, fee_id, student_id, installment_number,
      total_installments, amount_gnf, due_date, status, plan_revision
    ) values (
      v_school_id, p_fee_id, p_student_id, v_index + 1, p_count,
      v_base + case when v_index < v_remainder then 1 else 0 end,
      p_first_due_date + (v_index * p_interval_days), 'pending',
      v_new_revision
    );
  end loop;

  select coalesce(jsonb_agg(to_jsonb(i) order by i.installment_number), '[]'::jsonb)
  into v_new_entries
  from public.installments i
  where i.school_id = v_school_id and i.student_id = p_student_id
    and i.fee_id = p_fee_id and i.plan_revision = v_new_revision;

  insert into public.installment_plan_changes (
    school_id, student_id, fee_id, action, reason, actor_id,
    previous_revision, new_revision, previous_entries, new_entries
  ) values (
    v_school_id, p_student_id, p_fee_id, 'modify', btrim(p_reason),
    (select auth.uid()), v_previous_revision, v_new_revision,
    v_previous_entries, v_new_entries
  );

  return jsonb_build_object(
    'installments', v_new_entries,
    'plan_revision', v_new_revision,
    'previous_revision', v_previous_revision,
    'remaining_gnf', v_remaining,
    'coverage_gnf', v_coverage
  );
end;
$$;

revoke all on function public.modify_installment_plan(
  uuid, uuid, integer, date, integer, text
) from public, anon;
grant execute on function public.modify_installment_plan(
  uuid, uuid, integer, date, integer, text
) to authenticated;

create or replace function public.cancel_installment_plan(
  p_student_id uuid,
  p_fee_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_school_id uuid := (select private.current_school_id());
  v_previous_revision integer;
  v_previous_entries jsonb;
  v_cancelled integer;
begin
  if (select private.current_school_role()) <> 'accountant'
     or v_school_id is null or (select auth.uid()) is null then
    raise exception 'permission_finance_requise';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'motif_changement_echeancier_requis';
  end if;

  perform 1 from public.installments i
  where i.school_id = v_school_id and i.student_id = p_student_id
    and i.fee_id = p_fee_id
  for update;

  select max(i.plan_revision) into v_previous_revision
  from public.installments i
  where i.school_id = v_school_id and i.student_id = p_student_id
    and i.fee_id = p_fee_id and i.status = 'pending';
  if v_previous_revision is null then
    raise exception 'echeancier_introuvable';
  end if;

  select coalesce(jsonb_agg(to_jsonb(i) order by i.installment_number), '[]'::jsonb)
  into v_previous_entries
  from public.installments i
  where i.school_id = v_school_id and i.student_id = p_student_id
    and i.fee_id = p_fee_id and i.status = 'pending';

  update public.installments
  set status = 'cancelled', change_reason = btrim(p_reason),
      changed_by = (select auth.uid()), changed_at = now()
  where school_id = v_school_id and student_id = p_student_id
    and fee_id = p_fee_id and status = 'pending';
  get diagnostics v_cancelled = row_count;

  insert into public.installment_plan_changes (
    school_id, student_id, fee_id, action, reason, actor_id,
    previous_revision, new_revision, previous_entries, new_entries
  ) values (
    v_school_id, p_student_id, p_fee_id, 'cancel', btrim(p_reason),
    (select auth.uid()), v_previous_revision, null,
    v_previous_entries, null
  );

  return jsonb_build_object(
    'cancelled_count', v_cancelled,
    'previous_revision', v_previous_revision
  );
end;
$$;

revoke all on function public.cancel_installment_plan(uuid, uuid, text)
  from public, anon;
grant execute on function public.cancel_installment_plan(uuid, uuid, text)
  to authenticated;


-- ---------------------------------------------------------------------------
-- #185 Validation atomique d'une correction de note
-- ---------------------------------------------------------------------------
-- La correction post-publication naît `submitted` ; l'ancienne note
-- publiée reste en vigueur jusqu'à cette validation, par une autre
-- personne que l'auteur de la correction. Le résultat publié n'est pas
-- recalculé silencieusement : le retour signale le recalcul requis
-- (délibération / modification motivée du résultat, #187).

create or replace function public.validate_student_grade(p_grade_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_school_id uuid := (select private.current_school_id());
  v_role text := (select private.current_school_role());
  v_grade public.student_assessment_grades%rowtype;
  v_previous_status text;
  v_recalculation boolean := false;
begin
  if v_role not in ('registrar', 'director', 'admin')
     or v_school_id is null or (select auth.uid()) is null then
    raise exception 'role_non_autorise';
  end if;

  select * into v_grade
  from public.student_assessment_grades g
  where g.id = p_grade_id and g.school_id = v_school_id
  for update;
  if not found then
    raise exception 'note_introuvable';
  end if;
  if v_grade.status <> 'submitted' then
    raise exception 'note_non_soumise';
  end if;

  if v_grade.supersedes_id is not null then
    select g.status into v_previous_status
    from public.student_assessment_grades g
    where g.id = v_grade.supersedes_id and g.school_id = v_school_id
    for update;
    if v_previous_status in ('validated', 'published')
       and v_grade.entered_by is not null
       and v_grade.entered_by = (select auth.uid()) then
      raise exception 'validation_par_auteur_refusee';
    end if;
  end if;

  insert into public.student_grade_events (
    school_id, grade_id, action, actor_id, actor_role, reason
  ) values (
    v_school_id, v_grade.id, 'validated', (select auth.uid()), v_role,
    v_grade.correction_reason
  );

  if v_previous_status in ('validated', 'published') then
    update public.student_assessment_grades
    set status = 'superseded'
    where id = v_grade.supersedes_id and school_id = v_school_id;
  end if;

  update public.student_assessment_grades
  set status = 'validated', validated_by = (select auth.uid()),
      validated_at = now()
  where id = v_grade.id
  returning * into v_grade;

  select exists (
    select 1
    from public.pedagogical_enrollments pe
    join public.student_results r
      on r.administrative_enrollment_id = pe.administrative_enrollment_id
     and r.school_id = v_school_id and r.status = 'published'
    where pe.id = v_grade.pedagogical_enrollment_id
  ) into v_recalculation;

  return jsonb_build_object(
    'grade', to_jsonb(v_grade),
    'result_recalculation_required', v_recalculation
  );
end;
$$;

revoke all on function public.validate_student_grade(uuid) from public, anon;
grant execute on function public.validate_student_grade(uuid) to authenticated;

commit;
