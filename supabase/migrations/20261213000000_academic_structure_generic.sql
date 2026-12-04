-- Generic academic organization configurable per program.
-- LMD remains one supported model; no LMD-only field is mandatory for other models.
-- Additive and backward compatible: historical curricula, enrollments and results keep their references.
begin;

-- 1. PROGRAM CONFIGURATION -------------------------------------------------
-- The structure model describes how a program is organized. LMD is the legacy
-- model and is backfilled explicitly; no default is left for future programs.
alter table public.programs
  add column if not exists structure_model text,
  add column if not exists structure_config jsonb not null default '{}'::jsonb,
  add column if not exists degree_label text,
  add column if not exists duration_periods integer,
  add column if not exists credits_required integer;

update public.programs
set structure_model = 'lmd'
where structure_model is null and lmd_level_id is not null;

update public.programs
set structure_model = 'custom'
where structure_model is null;

update public.programs
set degree_label = degree_type
where degree_label is null;

alter table public.programs
  alter column structure_model set not null;

alter table public.programs
  drop constraint if exists programs_structure_model_check;
alter table public.programs
  add constraint programs_structure_model_check check (
    structure_model in ('lmd', 'bts', 'engineering', 'university_diploma', 'certificate', 'custom')
  );

alter table public.programs
  drop constraint if exists programs_structure_config_check;
alter table public.programs
  add constraint programs_structure_config_check check (jsonb_typeof(structure_config) = 'object');

alter table public.programs
  drop constraint if exists programs_credits_required_check;
alter table public.programs
  add constraint programs_credits_required_check check (credits_required is null or credits_required between 0 and 2000);

alter table public.programs
  drop constraint if exists programs_duration_periods_check;
alter table public.programs
  add constraint programs_duration_periods_check check (duration_periods is null or duration_periods between 1 and 60);

-- LMD-only attributes become optional for non-LMD structures.
alter table public.programs alter column lmd_level_id drop not null;
alter table public.programs alter column standard_duration_semesters drop not null;
alter table public.programs alter column standard_duration_semesters drop default;
alter table public.programs alter column total_credits drop not null;
alter table public.programs alter column total_credits drop default;
alter table public.programs drop constraint if exists programs_degree_type_check;

comment on column public.programs.structure_model is
  'Pedagogical structure model: lmd, bts, engineering, university_diploma, certificate or custom.';
comment on column public.programs.structure_config is
  'Model-specific configuration. Unknown keys are preserved; no institutional rule is inferred.';

-- Credits are optional for models that do not use ECTS.
alter table public.curriculum_versions alter column total_credits drop not null;

-- 2. GENERIC CYCLES, LEVELS AND PERIODS ------------------------------------
create table if not exists public.academic_cycles (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  code text not null check (code ~ '^[A-Z0-9_-]{2,16}$'),
  name text not null check (length(btrim(name)) between 2 and 160),
  structure_model text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (school_id, code)
);

create unique index if not exists academic_cycles_id_school_uidx
  on public.academic_cycles (id, school_id);
create index if not exists academic_cycles_school_idx
  on public.academic_cycles (school_id, sort_order);

create table if not exists public.academic_levels (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  cycle_id uuid,
  program_id uuid,
  code text not null check (code ~ '^[A-Z0-9_-]{1,16}$'),
  name text not null check (length(btrim(name)) between 1 and 160),
  sort_order int not null default 0,
  duration_periods int check (duration_periods is null or duration_periods between 1 and 60),
  credits_required int check (credits_required is null or credits_required between 0 and 2000),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index if not exists academic_levels_id_school_uidx
  on public.academic_levels (id, school_id);
create unique index if not exists academic_levels_scope_code_uidx
  on public.academic_levels (
    school_id,
    coalesce(program_id, '00000000-0000-0000-0000-000000000000'::uuid),
    code
  );
create index if not exists academic_levels_program_idx
  on public.academic_levels (school_id, program_id, sort_order);
create index if not exists academic_levels_cycle_idx
  on public.academic_levels (school_id, cycle_id, sort_order);

alter table public.academic_levels
  drop constraint if exists academic_levels_cycle_school_fk;
alter table public.academic_levels
  add constraint academic_levels_cycle_school_fk
  foreign key (cycle_id, school_id) references public.academic_cycles (id, school_id) on delete restrict;

alter table public.academic_levels
  drop constraint if exists academic_levels_program_school_fk;
alter table public.academic_levels
  add constraint academic_levels_program_school_fk
  foreign key (program_id, school_id) references public.programs (id, school_id) on delete cascade;

create table if not exists public.academic_periods (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  academic_year_id uuid not null,
  program_id uuid,
  level_id uuid,
  parent_period_id uuid,
  code text not null check (code ~ '^[A-Z0-9_-]{1,24}$'),
  label text not null check (length(btrim(label)) between 1 and 160),
  period_type text not null check (period_type in ('semester', 'trimester', 'term', 'year', 'custom')),
  sequence int not null default 1 check (sequence between 1 and 60),
  start_date date not null,
  end_date date not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint academic_periods_dates_check check (end_date >= start_date)
);

create unique index if not exists academic_periods_id_school_uidx
  on public.academic_periods (id, school_id);
create unique index if not exists academic_periods_scope_code_uidx
  on public.academic_periods (
    school_id,
    academic_year_id,
    coalesce(program_id, '00000000-0000-0000-0000-000000000000'::uuid),
    code
  );
create index if not exists academic_periods_year_idx
  on public.academic_periods (school_id, academic_year_id, sequence);
create index if not exists academic_periods_program_idx
  on public.academic_periods (school_id, program_id, sequence);

alter table public.academic_periods
  drop constraint if exists academic_periods_year_school_fk;
alter table public.academic_periods
  add constraint academic_periods_year_school_fk
  foreign key (academic_year_id, school_id) references public.academic_years (id, school_id) on delete restrict;

alter table public.academic_periods
  drop constraint if exists academic_periods_program_school_fk;
alter table public.academic_periods
  add constraint academic_periods_program_school_fk
  foreign key (program_id, school_id) references public.programs (id, school_id) on delete cascade;

alter table public.academic_periods
  drop constraint if exists academic_periods_level_school_fk;
alter table public.academic_periods
  add constraint academic_periods_level_school_fk
  foreign key (level_id, school_id) references public.academic_levels (id, school_id) on delete restrict;

-- 3. GENERIC TEACHING UNITS ------------------------------------------------
-- UE/EC remain available as LMD capabilities, but credits, semester links and
-- the LMD code format are no longer mandatory.
alter table public.ues
  add column if not exists academic_period_id uuid,
  add column if not exists level_id uuid,
  add column if not exists unit_type text not null default 'ue',
  add column if not exists volume_horaire_cm int not null default 0,
  add column if not exists volume_horaire_td int not null default 0,
  add column if not exists volume_horaire_tp int not null default 0;

alter table public.ues alter column semester_id drop not null;
alter table public.ues alter column credits drop not null;
alter table public.ues drop constraint if exists ues_credits_check;
alter table public.ues
  add constraint ues_credits_check check (credits is null or (credits > 0 and credits <= 60));
alter table public.ues drop constraint if exists ues_code_check;
alter table public.ues
  add constraint ues_code_check check (length(btrim(code)) between 1 and 40);
alter table public.ues drop constraint if exists ues_period_reference_check;
alter table public.ues
  add constraint ues_period_reference_check check (semester_id is not null or academic_period_id is not null);

alter table public.ues
  drop constraint if exists ues_academic_period_school_fk;
alter table public.ues
  add constraint ues_academic_period_school_fk
  foreign key (academic_period_id) references public.academic_periods (id) on delete restrict;

alter table public.ues
  drop constraint if exists ues_level_school_fk;
alter table public.ues
  add constraint ues_level_school_fk
  foreign key (level_id) references public.academic_levels (id) on delete restrict;

alter table public.ecs alter column credits drop not null;
alter table public.ecs drop constraint if exists ecs_credits_check;
alter table public.ecs
  add constraint ecs_credits_check check (credits is null or (credits > 0 and credits <= 60));
alter table public.ecs drop constraint if exists ecs_code_check;
alter table public.ecs
  add constraint ecs_code_check check (length(btrim(code)) between 1 and 48);

-- 4. GROUPS, PROMOTIONS AND TEACHING ASSIGNMENTS --------------------------
create table if not exists public.student_groups (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  academic_year_id uuid not null,
  program_id uuid not null,
  level_id uuid,
  curriculum_version_id uuid,
  code text not null check (code ~ '^[A-Z0-9_-]{1,24}$'),
  name text not null check (length(btrim(name)) between 1 and 160),
  capacity int check (capacity is null or capacity > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (school_id, academic_year_id, code)
);

create unique index if not exists student_groups_id_school_uidx
  on public.student_groups (id, school_id);
create index if not exists student_groups_program_idx
  on public.student_groups (school_id, program_id, academic_year_id);

alter table public.student_groups
  drop constraint if exists student_groups_year_school_fk;
alter table public.student_groups
  add constraint student_groups_year_school_fk
  foreign key (academic_year_id, school_id) references public.academic_years (id, school_id) on delete restrict;

alter table public.student_groups
  drop constraint if exists student_groups_program_school_fk;
alter table public.student_groups
  add constraint student_groups_program_school_fk
  foreign key (program_id, school_id) references public.programs (id, school_id) on delete cascade;

alter table public.student_groups
  drop constraint if exists student_groups_level_school_fk;
alter table public.student_groups
  add constraint student_groups_level_school_fk
  foreign key (level_id, school_id) references public.academic_levels (id, school_id) on delete restrict;

alter table public.student_groups
  drop constraint if exists student_groups_version_school_fk;
alter table public.student_groups
  add constraint student_groups_version_school_fk
  foreign key (curriculum_version_id, school_id) references public.curriculum_versions (id, school_id) on delete restrict;

create table if not exists public.student_group_memberships (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  group_id uuid not null,
  student_id uuid not null,
  administrative_enrollment_id uuid,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  created_at timestamptz not null default now(),
  unique (group_id, student_id)
);

create unique index if not exists student_group_memberships_id_school_uidx
  on public.student_group_memberships (id, school_id);
create index if not exists student_group_memberships_student_idx
  on public.student_group_memberships (school_id, student_id);

alter table public.student_group_memberships
  drop constraint if exists student_group_memberships_group_school_fk;
alter table public.student_group_memberships
  add constraint student_group_memberships_group_school_fk
  foreign key (group_id, school_id) references public.student_groups (id, school_id) on delete cascade;

alter table public.student_group_memberships
  drop constraint if exists student_group_memberships_student_school_fk;
alter table public.student_group_memberships
  add constraint student_group_memberships_student_school_fk
  foreign key (school_id, student_id) references public.students (school_id, id) on delete cascade;

create table if not exists public.teaching_assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  academic_year_id uuid not null,
  teacher_id uuid not null,
  ue_id uuid,
  ec_id uuid,
  academic_period_id uuid,
  hours_cm numeric(6,2) not null default 0 check (hours_cm >= 0),
  hours_td numeric(6,2) not null default 0 check (hours_td >= 0),
  hours_tp numeric(6,2) not null default 0 check (hours_tp >= 0),
  assignment_role text not null default 'responsible'
    check (assignment_role in ('responsible', 'lecturer', 'assistant', 'examiner')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint teaching_assignments_target_check check (ue_id is not null or ec_id is not null)
);

create unique index if not exists teaching_assignments_id_school_uidx
  on public.teaching_assignments (id, school_id);
create unique index if not exists teaching_assignments_unique_scope
  on public.teaching_assignments (
    school_id, teacher_id, academic_year_id,
    coalesce(ue_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(ec_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(academic_period_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );
create index if not exists teaching_assignments_teacher_idx
  on public.teaching_assignments (school_id, teacher_id, academic_year_id);

alter table public.teaching_assignments
  drop constraint if exists teaching_assignments_year_school_fk;
alter table public.teaching_assignments
  add constraint teaching_assignments_year_school_fk
  foreign key (academic_year_id, school_id) references public.academic_years (id, school_id) on delete restrict;

alter table public.teaching_assignments
  drop constraint if exists teaching_assignments_teacher_school_fk;
alter table public.teaching_assignments
  add constraint teaching_assignments_teacher_school_fk
  foreign key (school_id, teacher_id) references public.teachers (school_id, id) on delete cascade;

alter table public.teaching_assignments
  drop constraint if exists teaching_assignments_ue_fk;
alter table public.teaching_assignments
  add constraint teaching_assignments_ue_fk
  foreign key (ue_id) references public.ues (id) on delete cascade;

alter table public.teaching_assignments
  drop constraint if exists teaching_assignments_ec_fk;
alter table public.teaching_assignments
  add constraint teaching_assignments_ec_fk
  foreign key (ec_id) references public.ecs (id) on delete cascade;

alter table public.teaching_assignments
  drop constraint if exists teaching_assignments_period_school_fk;
alter table public.teaching_assignments
  add constraint teaching_assignments_period_school_fk
  foreign key (academic_period_id, school_id) references public.academic_periods (id, school_id) on delete restrict;

-- 5. STUDENT ACADEMIC PATH AND PROGRESSION --------------------------------
create table if not exists public.student_academic_paths (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null,
  program_id uuid not null,
  entry_academic_year_id uuid not null,
  entry_level_id uuid,
  status text not null default 'active'
    check (status in ('active', 'completed', 'withdrawn', 'graduated', 'suspended')),
  created_at timestamptz not null default now(),
  unique (student_id, program_id, entry_academic_year_id)
);

create unique index if not exists student_academic_paths_id_school_uidx
  on public.student_academic_paths (id, school_id);
create index if not exists student_academic_paths_student_idx
  on public.student_academic_paths (school_id, student_id);

alter table public.student_academic_paths
  drop constraint if exists student_academic_paths_student_school_fk;
alter table public.student_academic_paths
  add constraint student_academic_paths_student_school_fk
  foreign key (school_id, student_id) references public.students (school_id, id) on delete cascade;

alter table public.student_academic_paths
  drop constraint if exists student_academic_paths_program_school_fk;
alter table public.student_academic_paths
  add constraint student_academic_paths_program_school_fk
  foreign key (program_id, school_id) references public.programs (id, school_id) on delete restrict;

alter table public.student_academic_paths
  drop constraint if exists student_academic_paths_entry_year_school_fk;
alter table public.student_academic_paths
  add constraint student_academic_paths_entry_year_school_fk
  foreign key (entry_academic_year_id, school_id) references public.academic_years (id, school_id) on delete restrict;

alter table public.student_academic_paths
  drop constraint if exists student_academic_paths_entry_level_school_fk;
alter table public.student_academic_paths
  add constraint student_academic_paths_entry_level_school_fk
  foreign key (entry_level_id, school_id) references public.academic_levels (id, school_id) on delete restrict;

create table if not exists public.student_progressions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  path_id uuid not null,
  academic_year_id uuid not null,
  level_id uuid,
  outcome text not null check (outcome in ('admitted', 'repeating', 'deferred', 'graduated', 'withdrawn')),
  decision_at timestamptz not null default now(),
  decided_by uuid,
  result_id uuid,
  notes text,
  created_at timestamptz not null default now(),
  unique (path_id, academic_year_id)
);

create unique index if not exists student_progressions_id_school_uidx
  on public.student_progressions (id, school_id);
create index if not exists student_progressions_year_idx
  on public.student_progressions (school_id, academic_year_id, outcome);

alter table public.student_progressions
  drop constraint if exists student_progressions_path_school_fk;
alter table public.student_progressions
  add constraint student_progressions_path_school_fk
  foreign key (path_id, school_id) references public.student_academic_paths (id, school_id) on delete cascade;

alter table public.student_progressions
  drop constraint if exists student_progressions_year_school_fk;
alter table public.student_progressions
  add constraint student_progressions_year_school_fk
  foreign key (academic_year_id, school_id) references public.academic_years (id, school_id) on delete restrict;

alter table public.student_progressions
  drop constraint if exists student_progressions_level_school_fk;
alter table public.student_progressions
  add constraint student_progressions_level_school_fk
  foreign key (level_id, school_id) references public.academic_levels (id, school_id) on delete restrict;

-- 6. ASSESSMENT COMPONENTS AND GRADES -------------------------------------
create table if not exists public.assessment_components (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  curriculum_version_id uuid not null,
  ue_id uuid,
  ec_id uuid,
  academic_period_id uuid,
  semester_id uuid,
  code text not null check (length(btrim(code)) between 1 and 32),
  label text not null check (length(btrim(label)) between 1 and 160),
  assessment_type text not null default 'examen_terminal'
    check (assessment_type in ('examen_terminal', 'controle_continu', 'projet', 'memoire', 'stage', 'oral')),
  coefficient numeric(5,2) not null check (coefficient > 0),
  max_score numeric(6,2) not null default 20 check (max_score > 0),
  weight numeric(5,2) check (weight is null or (weight > 0 and weight <= 100)),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint assessment_components_target_check check (ue_id is not null or ec_id is not null)
);

create unique index if not exists assessment_components_id_school_uidx
  on public.assessment_components (id, school_id);
create unique index if not exists assessment_components_version_code_uidx
  on public.assessment_components (school_id, curriculum_version_id, code);
create index if not exists assessment_components_ue_idx
  on public.assessment_components (school_id, ue_id);

alter table public.assessment_components
  drop constraint if exists assessment_components_version_school_fk;
alter table public.assessment_components
  add constraint assessment_components_version_school_fk
  foreign key (curriculum_version_id, school_id) references public.curriculum_versions (id, school_id) on delete cascade;

alter table public.assessment_components
  drop constraint if exists assessment_components_ue_fk;
alter table public.assessment_components
  add constraint assessment_components_ue_fk
  foreign key (ue_id) references public.ues (id) on delete cascade;

alter table public.assessment_components
  drop constraint if exists assessment_components_ec_fk;
alter table public.assessment_components
  add constraint assessment_components_ec_fk
  foreign key (ec_id) references public.ecs (id) on delete cascade;

alter table public.assessment_components
  drop constraint if exists assessment_components_period_school_fk;
alter table public.assessment_components
  add constraint assessment_components_period_school_fk
  foreign key (academic_period_id, school_id) references public.academic_periods (id, school_id) on delete restrict;

create table if not exists public.student_assessment_grades (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  assessment_component_id uuid not null,
  pedagogical_enrollment_id uuid not null,
  student_id uuid not null,
  score numeric(6,2) not null check (score >= 0),
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'validated', 'published', 'superseded')),
  entered_by uuid,
  entered_at timestamptz not null default now(),
  validated_by uuid,
  validated_at timestamptz,
  published_at timestamptz,
  revision int not null default 1 check (revision > 0),
  supersedes_id uuid,
  created_at timestamptz not null default now(),
  unique (assessment_component_id, pedagogical_enrollment_id, revision)
);

create unique index if not exists student_assessment_grades_id_school_uidx
  on public.student_assessment_grades (id, school_id);
create index if not exists student_assessment_grades_student_idx
  on public.student_assessment_grades (school_id, student_id);
create index if not exists student_assessment_grades_enrollment_idx
  on public.student_assessment_grades (pedagogical_enrollment_id);

alter table public.student_assessment_grades
  drop constraint if exists student_assessment_grades_component_school_fk;
alter table public.student_assessment_grades
  add constraint student_assessment_grades_component_school_fk
  foreign key (assessment_component_id, school_id) references public.assessment_components (id, school_id) on delete cascade;

alter table public.student_assessment_grades
  drop constraint if exists student_assessment_grades_enrollment_fk;
alter table public.student_assessment_grades
  add constraint student_assessment_grades_enrollment_fk
  foreign key (pedagogical_enrollment_id) references public.pedagogical_enrollments (id) on delete cascade;

alter table public.student_assessment_grades
  drop constraint if exists student_assessment_grades_student_school_fk;
alter table public.student_assessment_grades
  add constraint student_assessment_grades_student_school_fk
  foreign key (school_id, student_id) references public.students (school_id, id) on delete cascade;

-- 7. OFFICIAL RESULTS AND MODIFICATION HISTORY ----------------------------
create table if not exists public.student_results (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  administrative_enrollment_id uuid not null,
  student_id uuid not null,
  academic_year_id uuid not null,
  academic_period_id uuid,
  semester_id uuid,
  status text not null default 'calculated'
    check (status in ('calculated', 'validated', 'published', 'superseded')),
  average numeric(5,2) check (average is null or (average >= 0 and average <= 20)),
  credits_earned int check (credits_earned is null or credits_earned >= 0),
  decision text check (decision is null or decision in ('admitted', 'repeating', 'deferred', 'graduated', 'withdrawn')),
  revision int not null default 1 check (revision > 0),
  calculated_at timestamptz,
  validated_by uuid,
  validated_at timestamptz,
  published_by uuid,
  published_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  unique (administrative_enrollment_id, academic_year_id, academic_period_id, semester_id, revision)
);

create unique index if not exists administrative_enrollments_id_school_uidx
  on public.administrative_enrollments (id, school_id);

create unique index if not exists student_results_id_school_uidx
  on public.student_results (id, school_id);
create index if not exists student_results_student_idx
  on public.student_results (school_id, student_id, academic_year_id);

alter table public.student_results
  drop constraint if exists student_results_admin_school_fk;
alter table public.student_results
  add constraint student_results_admin_school_fk
  foreign key (administrative_enrollment_id, school_id) references public.administrative_enrollments (id, school_id) on delete cascade;

alter table public.student_results
  drop constraint if exists student_results_student_school_fk;
alter table public.student_results
  add constraint student_results_student_school_fk
  foreign key (school_id, student_id) references public.students (school_id, id) on delete cascade;

alter table public.student_results
  drop constraint if exists student_results_year_school_fk;
alter table public.student_results
  add constraint student_results_year_school_fk
  foreign key (academic_year_id, school_id) references public.academic_years (id, school_id) on delete restrict;

alter table public.student_results
  drop constraint if exists student_results_period_school_fk;
alter table public.student_results
  add constraint student_results_period_school_fk
  foreign key (academic_period_id, school_id) references public.academic_periods (id, school_id) on delete restrict;

alter table public.student_results
  drop constraint if exists student_results_semester_fk;
alter table public.student_results
  add constraint student_results_semester_fk
  foreign key (semester_id) references public.semesters (id) on delete restrict;

create table if not exists public.student_result_changes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  result_id uuid not null,
  previous_status text not null,
  new_status text not null,
  previous_values jsonb not null,
  new_values jsonb not null,
  reason text not null check (length(btrim(reason)) between 3 and 1000),
  changed_by uuid,
  changed_at timestamptz not null default now()
);

create index if not exists student_result_changes_result_idx
  on public.student_result_changes (school_id, result_id, changed_at desc);

alter table public.student_result_changes
  drop constraint if exists student_result_changes_result_school_fk;
alter table public.student_result_changes
  add constraint student_result_changes_result_school_fk
  foreign key (result_id, school_id) references public.student_results (id, school_id) on delete cascade;

-- A published result can only be modified with an explicit reason. The reason
-- must be supplied per transaction through `univia.result_change_reason`.
create or replace function private.protect_published_student_result()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
begin
  if old.status = 'published' then
    v_reason := nullif(btrim(coalesce(current_setting('univia.result_change_reason', true), '')), '');
    if v_reason is null or length(v_reason) < 3 then
      raise exception 'published result modifications require an explicit reason'
        using errcode = '22023';
    end if;

    insert into public.student_result_changes (
      school_id, result_id, previous_status, new_status,
      previous_values, new_values, reason, changed_by
    ) values (
      old.school_id,
      old.id,
      old.status,
      new.status,
      to_jsonb(old) - 'school_id',
      to_jsonb(new) - 'school_id',
      v_reason,
      (select auth.uid())
    );
  end if;

  return new;
end;
$$;

revoke all on function private.protect_published_student_result() from public, anon, authenticated;

drop trigger if exists student_results_protect_published on public.student_results;
create trigger student_results_protect_published
before update on public.student_results
for each row execute function private.protect_published_student_result();

-- Authorized correction of a published result. The reason is mandatory and the
-- BEFORE trigger records the previous and new values in student_result_changes.
create or replace function public.modify_published_student_result(
  p_result_id uuid,
  p_reason text,
  p_average numeric default null,
  p_credits_earned int default null,
  p_decision text default null
)
returns public.student_results
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result public.student_results%rowtype;
  v_school uuid;
begin
  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'a reason is required to modify a published result' using errcode = '22023';
  end if;

  select * into v_result from public.student_results where id = p_result_id;
  if not found then
    raise exception 'result not found' using errcode = 'P0002';
  end if;

  if not (select private.is_platform_admin()) then
    if (select private.current_school_id()) is distinct from v_result.school_id then
      raise exception 'cross-tenant result change is forbidden' using errcode = '42501';
    end if;
    if (select private.current_school_role()) not in ('director','admin','registrar') then
      raise exception 'role cannot modify published results' using errcode = '42501';
    end if;
  end if;

  if v_result.status <> 'published' then
    raise exception 'only published results require this correction path' using errcode = '22023';
  end if;

  perform set_config('univia.result_change_reason', btrim(p_reason), true);

  update public.student_results
  set average = coalesce(p_average, average),
      credits_earned = coalesce(p_credits_earned, credits_earned),
      decision = coalesce(p_decision, decision),
      revision = revision + 1
  where id = p_result_id
  returning * into v_result;

  perform set_config('univia.result_change_reason', '', true);
  return v_result;
end;
$$;

revoke all on function public.modify_published_student_result(uuid, text, numeric, int, text) from public, anon;
grant execute on function public.modify_published_student_result(uuid, text, numeric, int, text) to authenticated, service_role;

-- 8. ACADEMIC RULE EFFECTIVE PERIOD --------------------------------------
alter table public.academic_rules
  add column if not exists academic_period_id uuid,
  add column if not exists effective_from date,
  add column if not exists effective_to date;

alter table public.academic_rules
  drop constraint if exists academic_rules_effective_dates_check;
alter table public.academic_rules
  add constraint academic_rules_effective_dates_check check (
    effective_to is null or (effective_from is not null and effective_to >= effective_from)
  );

alter table public.academic_rules
  drop constraint if exists academic_rules_period_school_fk;
alter table public.academic_rules
  add constraint academic_rules_period_school_fk
  foreign key (academic_period_id, school_id) references public.academic_periods (id, school_id) on delete restrict;

-- 9. RLS, PRIVILEGES AND AUDIT -------------------------------------------
alter table public.academic_cycles enable row level security;
alter table public.academic_levels enable row level security;
alter table public.academic_periods enable row level security;
alter table public.student_groups enable row level security;
alter table public.student_group_memberships enable row level security;
alter table public.teaching_assignments enable row level security;
alter table public.student_academic_paths enable row level security;
alter table public.student_progressions enable row level security;
alter table public.assessment_components enable row level security;
alter table public.student_assessment_grades enable row level security;
alter table public.student_results enable row level security;
alter table public.student_result_changes enable row level security;

revoke all on public.academic_cycles, public.academic_levels, public.academic_periods,
  public.student_groups, public.student_group_memberships, public.teaching_assignments,
  public.student_academic_paths, public.student_progressions,
  public.assessment_components, public.student_assessment_grades,
  public.student_results, public.student_result_changes
from public, anon, authenticated;

grant select, insert, update, delete on public.academic_cycles, public.academic_levels,
  public.academic_periods, public.student_groups, public.student_group_memberships,
  public.teaching_assignments, public.student_academic_paths, public.student_progressions,
  public.assessment_components, public.student_assessment_grades,
  public.student_results
to authenticated;

grant select on public.student_result_changes to authenticated;
grant all on public.academic_cycles, public.academic_levels, public.academic_periods,
  public.student_groups, public.student_group_memberships, public.teaching_assignments,
  public.student_academic_paths, public.student_progressions,
  public.assessment_components, public.student_assessment_grades,
  public.student_results, public.student_result_changes
to service_role;

-- Result history is append-only: clients may read it but never forge entries.
revoke insert, update, delete on public.student_result_changes from authenticated;

drop policy if exists "school academic catalog read" on public.academic_cycles;
drop policy if exists "school academic catalog read" on public.academic_cycles;
drop policy if exists "school academic catalog read select" on public.academic_cycles;
drop policy if exists "school academic catalog read insert" on public.academic_cycles;
drop policy if exists "school academic catalog read update" on public.academic_cycles;

create policy "school academic catalog read select" on public.academic_cycles
for select to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','accountant','teacher'))
);

create policy "school academic catalog read insert" on public.academic_cycles
for insert to authenticated with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

create policy "school academic catalog read update" on public.academic_cycles
for update to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','accountant','teacher'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

drop policy if exists "school academic levels read" on public.academic_levels;
drop policy if exists "school academic levels read" on public.academic_levels;
drop policy if exists "school academic levels read select" on public.academic_levels;
drop policy if exists "school academic levels read insert" on public.academic_levels;
drop policy if exists "school academic levels read update" on public.academic_levels;

create policy "school academic levels read select" on public.academic_levels
for select to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','accountant','teacher'))
);

create policy "school academic levels read insert" on public.academic_levels
for insert to authenticated with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

create policy "school academic levels read update" on public.academic_levels
for update to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','accountant','teacher'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

drop policy if exists "school academic periods read" on public.academic_periods;
drop policy if exists "school academic periods read" on public.academic_periods;
drop policy if exists "school academic periods read select" on public.academic_periods;
drop policy if exists "school academic periods read insert" on public.academic_periods;
drop policy if exists "school academic periods read update" on public.academic_periods;

create policy "school academic periods read select" on public.academic_periods
for select to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','accountant','teacher'))
);

create policy "school academic periods read insert" on public.academic_periods
for insert to authenticated with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

create policy "school academic periods read update" on public.academic_periods
for update to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','accountant','teacher'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

drop policy if exists "school student groups read" on public.student_groups;
drop policy if exists "school student groups read" on public.student_groups;
drop policy if exists "school student groups read select" on public.student_groups;
drop policy if exists "school student groups read insert" on public.student_groups;
drop policy if exists "school student groups read update" on public.student_groups;

create policy "school student groups read select" on public.student_groups
for select to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','accountant','teacher'))
);

create policy "school student groups read insert" on public.student_groups
for insert to authenticated with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

create policy "school student groups read update" on public.student_groups
for update to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','accountant','teacher'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

drop policy if exists "school student group memberships read" on public.student_group_memberships;
drop policy if exists "school student group memberships read" on public.student_group_memberships;
drop policy if exists "school student group memberships read select" on public.student_group_memberships;
drop policy if exists "school student group memberships read insert" on public.student_group_memberships;
drop policy if exists "school student group memberships read update" on public.student_group_memberships;

create policy "school student group memberships read select" on public.student_group_memberships
for select to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','teacher'))
);

create policy "school student group memberships read insert" on public.student_group_memberships
for insert to authenticated with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

create policy "school student group memberships read update" on public.student_group_memberships
for update to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','teacher'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

drop policy if exists "school teaching assignments read" on public.teaching_assignments;
drop policy if exists "school teaching assignments read" on public.teaching_assignments;
drop policy if exists "school teaching assignments read select" on public.teaching_assignments;
drop policy if exists "school teaching assignments read insert" on public.teaching_assignments;
drop policy if exists "school teaching assignments read update" on public.teaching_assignments;

create policy "school teaching assignments read select" on public.teaching_assignments
for select to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and ((select private.current_school_role()) in ('director','admin','registrar','accountant')
        or ((select private.current_school_role()) = 'teacher'
            and teacher_id = (select private.current_teacher_id()))))
);

create policy "school teaching assignments read insert" on public.teaching_assignments
for insert to authenticated with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

create policy "school teaching assignments read update" on public.teaching_assignments
for update to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and ((select private.current_school_role()) in ('director','admin','registrar','accountant')
        or ((select private.current_school_role()) = 'teacher'
            and teacher_id = (select private.current_teacher_id()))))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

drop policy if exists "school academic paths read" on public.student_academic_paths;
drop policy if exists "school academic paths read" on public.student_academic_paths;
drop policy if exists "school academic paths read select" on public.student_academic_paths;
drop policy if exists "school academic paths read insert" on public.student_academic_paths;
drop policy if exists "school academic paths read update" on public.student_academic_paths;

create policy "school academic paths read select" on public.student_academic_paths
for select to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','teacher'))
);

create policy "school academic paths read insert" on public.student_academic_paths
for insert to authenticated with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

create policy "school academic paths read update" on public.student_academic_paths
for update to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','teacher'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

drop policy if exists "school progressions read" on public.student_progressions;
drop policy if exists "school progressions read" on public.student_progressions;
drop policy if exists "school progressions read select" on public.student_progressions;
drop policy if exists "school progressions read insert" on public.student_progressions;
drop policy if exists "school progressions read update" on public.student_progressions;

create policy "school progressions read select" on public.student_progressions
for select to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','teacher'))
);

create policy "school progressions read insert" on public.student_progressions
for insert to authenticated with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

create policy "school progressions read update" on public.student_progressions
for update to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','teacher'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

drop policy if exists "school assessment components read" on public.assessment_components;
drop policy if exists "school assessment components read" on public.assessment_components;
drop policy if exists "school assessment components read select" on public.assessment_components;
drop policy if exists "school assessment components read insert" on public.assessment_components;
drop policy if exists "school assessment components read update" on public.assessment_components;

create policy "school assessment components read select" on public.assessment_components
for select to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','teacher'))
);

create policy "school assessment components read insert" on public.assessment_components
for insert to authenticated with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

create policy "school assessment components read update" on public.assessment_components
for update to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','teacher'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

drop policy if exists "school assessment grades read" on public.student_assessment_grades;
drop policy if exists "school assessment grades read" on public.student_assessment_grades;
drop policy if exists "school assessment grades read select" on public.student_assessment_grades;
drop policy if exists "school assessment grades read insert" on public.student_assessment_grades;
drop policy if exists "school assessment grades read update" on public.student_assessment_grades;

create policy "school assessment grades read select" on public.student_assessment_grades
for select to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','teacher'))
);

create policy "school assessment grades read insert" on public.student_assessment_grades
for insert to authenticated with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','teacher'))
);

create policy "school assessment grades read update" on public.student_assessment_grades
for update to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','teacher'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','teacher'))
);

drop policy if exists "school student results read" on public.student_results;
drop policy if exists "school student results read" on public.student_results;
drop policy if exists "school student results read select" on public.student_results;
drop policy if exists "school student results read insert" on public.student_results;
drop policy if exists "school student results read update" on public.student_results;

create policy "school student results read select" on public.student_results
for select to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and ((select private.current_school_role()) in ('director','admin','registrar','teacher')
        or ((select private.current_school_role()) = 'accountant' and status = 'published')))
);

create policy "school student results read insert" on public.student_results
for insert to authenticated with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

create policy "school student results read update" on public.student_results
for update to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and ((select private.current_school_role()) in ('director','admin','registrar','teacher')
        or ((select private.current_school_role()) = 'accountant' and status = 'published')))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

drop policy if exists "school student result changes read" on public.student_result_changes;
create policy "school student result changes read" on public.student_result_changes
for select to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

drop trigger if exists audit_academic_cycles_changes on public.academic_cycles;
create trigger audit_academic_cycles_changes after insert or update or delete on public.academic_cycles
  for each row execute function private.audit_row_change();

drop trigger if exists audit_academic_levels_changes on public.academic_levels;
create trigger audit_academic_levels_changes after insert or update or delete on public.academic_levels
  for each row execute function private.audit_row_change();

drop trigger if exists audit_academic_periods_changes on public.academic_periods;
create trigger audit_academic_periods_changes after insert or update or delete on public.academic_periods
  for each row execute function private.audit_row_change();

drop trigger if exists audit_student_groups_changes on public.student_groups;
create trigger audit_student_groups_changes after insert or update or delete on public.student_groups
  for each row execute function private.audit_row_change();

drop trigger if exists audit_teaching_assignments_changes on public.teaching_assignments;
create trigger audit_teaching_assignments_changes after insert or update or delete on public.teaching_assignments
  for each row execute function private.audit_row_change();

drop trigger if exists audit_assessment_components_changes on public.assessment_components;
create trigger audit_assessment_components_changes after insert or update or delete on public.assessment_components
  for each row execute function private.audit_row_change();

drop trigger if exists audit_student_results_changes on public.student_results;
create trigger audit_student_results_changes after insert or update or delete on public.student_results
  for each row execute function private.audit_row_change();

comment on table public.academic_periods is
  'Configurable periods (semester, trimester, term, year or custom) attached to an academic year and optionally a program.';
comment on table public.assessment_components is
  'Configurable evaluation components with explicit coefficients; no institutional default is inferred.';
comment on table public.student_results is
  'Calculated, validated and published results. Published rows can only be modified with a recorded reason.';

commit;
