-- UNIVIA — Socle académique LMD (Licence-Master-Doctorat).
-- Additive migration: préserve les tables historiques (classes, students, courses, attendance).
-- À exécuter après 20261129003915_20261128233000_multi_school_foundation.sql
-- et 20261129003920_20261128235000_school_roles_storage.sql.

begin;

-- 1. ANNÉES ACADÉMIQUES
create table if not exists public.academic_years (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  label text not null,                         -- ex. "2026-2027"
  start_date date not null,                    -- début officiel (rentrée)
  end_date date not null,                      -- fin officielle (fin examens)
  is_current boolean not null default false,   -- une seule par établissement
  created_at timestamptz not null default now(),
  unique (school_id, label)
);

create index if not exists academic_years_school_idx on public.academic_years (school_id);
create index if not exists academic_years_current_idx on public.academic_years (school_id, is_current) where is_current is true;

-- 2. SEMESTRES
create table if not exists public.semesters (
  id uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  number int not null check (number in (1, 2)), -- S1 / S2
  label text not null,                          -- ex. "S1 2026-2027"
  start_date date not null,
  end_date date not null,
  exam_start_date date,                         -- début session examens
  exam_end_date date,                           -- fin session examens
  created_at timestamptz not null default now(),
  unique (academic_year_id, number)
);

create index if not exists semesters_academic_year_idx on public.semesters (academic_year_id);

-- 3. FACULTÉS
create table if not exists public.faculties (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  name text not null check (length(btrim(name)) between 2 and 160),
  code text not null check (code ~ '^[A-Z]{2,6}$'), -- code court ex. "ST", "SEG", "FDS"
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (school_id, name),
  unique (school_id, code)
);

create index if not exists faculties_school_idx on public.faculties (school_id);

-- 4. DÉPARTEMENTS
create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculties(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete restrict,
  name text not null check (length(btrim(name)) between 2 and 160),
  code text not null check (code ~ '^[A-Z]{2,8}$'),
  head_teacher_id uuid references public.teachers(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (school_id, name),
  unique (school_id, code)
);

create index if not exists departments_faculty_idx on public.departments (faculty_id);
create index if not exists departments_school_idx on public.departments (school_id);

-- 5. NIVEAUX LMD
create table if not exists public.lmd_levels (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  name text not null check (name in ('Licence', 'Master', 'Doctorat')), -- valeurs contrôlées
  code text not null check (code in ('L', 'M', 'D')),
  cycle_order int not null check (cycle_order in (1, 2, 3)), -- 1=Licence, 2=Master, 3=Doctorat
  standard_duration_years int not null default 3, -- 3 pour Licence, 2 pour Master, 3+ pour Doctorat
  created_at timestamptz not null default now(),
  unique (school_id, code)
);

-- 5. FORMATIONS (PROGRAMMES)
create table if not exists public.programs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  department_id uuid not null references public.departments(id) on delete restrict,
  lmd_level_id uuid not null references public.lmd_levels(id) on delete restrict,
  name text not null check (length(btrim(name)) between 2 and 160),
  code text not null check (code ~ '^[A-Z]{2,10}$'), -- ex. "MIAGE-L3", "INFO-M1"
  degree_type text not null check (degree_type in ('Licence', 'Master', 'Doctorat', 'Diplôme universitaire', 'Certificat')),
  accreditor text, -- organisme d'accréditation (CAMES, ministère, etc.)
  standard_duration_semesters int not null default 6, -- 6 semestres = 3 ans Licence
  total_credits int not null default 180, -- ECTS total (Licence 180, Master 120)
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (school_id, code)
);

create index if not exists programs_school_idx on public.programs (school_id);
create index if not exists programs_department_idx on public.programs (department_id);
create index if not exists programs_lmd_level_idx on public.programs (lmd_level_id);

-- 6. VERSIONS DE MAQUETTE PÉDAGOGIQUE (CURRICULUM)
create table if not exists public.curriculum_versions (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs(id) on delete cascade,
  version text not null, -- ex. "2026-v1", "2027-v2"
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  effective_from date not null, -- date d'entrée en vigueur
  effective_to date, -- date de fin (null = version courante)
  total_credits int not null, -- crédits ECTS de cette version
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  unique (program_id, version)
);

create index if not exists curriculum_versions_program_idx on public.curriculum_versions (program_id);
create index if not exists curriculum_versions_academic_year_idx on public.curriculum_versions (academic_year_id);

-- 7. UNITÉS D'ENSEIGNEMENT (UE)
create table if not exists public.ues (
  id uuid primary key default gen_random_uuid(),
  curriculum_version_id uuid not null references public.curriculum_versions(id) on delete cascade,
  semester_id uuid not null references public.semesters(id) on delete restrict,
  code text not null check (code ~ '^[A-Z]{2,8}-\d+$'), -- ex. "INFO-301", "MATH-101"
  name text not null check (length(btrim(name)) between 2 and 160),
  credits int not null check (credits > 0 and credits <= 30), -- ECTS
  is_mandatory boolean not null default true,
  department_id uuid references public.departments(id) on delete set null,
  coordinator_teacher_id uuid references public.teachers(id) on delete set null,
  description text,
  created_at timestamptz not null default now(),
  unique (curriculum_version_id, code)
);

create index if not exists ues_curriculum_idx on public.ues (curriculum_version_id);
create index if not exists ues_semester_idx on public.ues (semester_id);
create index if not exists ues_department_idx on public.ues (department_id);

-- 8. ÉLÉMENTS CONSTITUTIFS (EC)
create table if not exists public.ecs (
  id uuid primary key default gen_random_uuid(),
  ue_id uuid not null references public.ues(id) on delete cascade,
  code text not null check (code ~ '^[A-Z]{2,8}-\d+-\d+$'), -- ex. "INFO-301-01"
  name text not null check (length(btrim(name)) between 2 and 160),
  credits int not null check (credits > 0 and credits <= 30), -- ECTS
  volume_horaire_cm int default 0, -- heures CM
  volume_horaire_td int default 0, -- heures TD
  volume_horaire_tp int default 0, -- heures TP
  teacher_id uuid references public.teachers(id) on delete set null,
  salle_id uuid references public.classes(id) on delete set null, -- réutilise classes pour les salles
  evaluation_type text check (evaluation_type in ('examen_terminal', 'controle_continu', 'projet', 'memoire', 'stage', 'oral')),
  created_at timestamptz not null default now(),
  unique (ue_id, code)
);

create index if not exists ecs_ue_idx on public.ecs (ue_id);
create index if not exists ecs_teacher_idx on public.ecs (teacher_id);

-- 9. INSCRIPTION ADMINISTRATIVE (élève ↔ établissement + année + formation)
create table if not exists public.administrative_enrollments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete cascade,
  program_id uuid not null references public.programs(id) on delete restrict,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  curriculum_version_id uuid not null references public.curriculum_versions(id) on delete restrict,
  enrollment_number text not null, -- numéro d'inscription admin (ex. "UCAO-2026-00123")
  status text not null default 'active' check (status in ('active', 'suspended', 'graduated', 'withdrawn', 'deferred')),
  enrolled_at timestamptz not null default now(),
  validated_at timestamptz,
  validated_by uuid references auth.users(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  unique (school_id, enrollment_number),
  unique (student_id, academic_year_id) -- un élève = une inscription admin par année
);

create index if not exists admin_enrollments_school_idx on public.administrative_enrollments (school_id);
create index if not exists admin_enrollments_student_idx on public.administrative_enrollments (student_id);
create index if not exists admin_enrollments_program_idx on public.administrative_enrollments (program_id);
create index if not exists admin_enrollments_academic_year_idx on public.administrative_enrollments (academic_year_id);
create index if not exists admin_enrollments_status_idx on public.administrative_enrollments (status);

-- 10. INSCRIPTION PÉDAGOGIQUE (élève ↔ UE/EC pour un semestre donné)
create table if not exists public.pedagogical_enrollments (
  id uuid primary key default gen_random_uuid(),
  administrative_enrollment_id uuid not null references public.administrative_enrollments(id) on delete cascade,
  ue_id uuid not null references public.ues(id) on delete cascade,
  semester_id uuid not null references public.semesters(id) on delete restrict,
  status text not null default 'enrolled' check (status in ('enrolled', 'validated', 'failed', 'waived', 'deferred')),
  enrolled_at timestamptz not null default now(),
  validated_at timestamptz,
  grade numeric(4,2), -- note sur 20 (ex: 14.50)
  credits_earned int default 0, -- crédits acquis (0 ou crédits UE si validé)
  teacher_validator_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (administrative_enrollment_id, ue_id)
);

create index if not exists ped_enrollments_admin_idx on public.pedagogical_enrollments (administrative_enrollment_id);
create index if not exists ped_enrollments_ue_idx on public.pedagogical_enrollments (ue_id);
create index if not exists ped_enrollments_semester_idx on public.pedagogical_enrollments (semester_id);
create index if not exists ped_enrollments_status_idx on public.pedagogical_enrollments (status);

-- 11. RÈGLES ACADÉMIQUES PAR ÉTABLISSEMENT
create table if not exists public.academic_rules (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  -- Capitalisation
  allow_credit_compensation boolean not null default false, -- compensation entre UE
  compensation_threshold numeric(3,1) default 10.0, -- seuil de compensation (sur 20)
  max_compensated_credits int default 0, -- crédits max compensables
  -- Rattrapages / Session 2
  allow_makeup_exams boolean not null default true,
  makeup_grade_cap numeric(3,1) default 12.0, -- note max au rattrapage (sur 20)
  -- Redoublement
  allow_repeat_year boolean not null default true,
  max_repeat_count int default 1, -- nombre max de redoublements
  -- Progression
  min_credits_to_progress int default 0, -- crédits min pour passer au semestre/niveau suivant
  require_all_mandatory_ue boolean not null default true, -- UE obligatoires toutes validées
  -- Seuils de validation
  ue_validation_threshold numeric(3,1) default 10.0, -- note min pour valider une UE (sur 20)
  ec_validation_threshold numeric(3,1) default 10.0,
  -- Délais
  enrollment_deadline_days int default 30, -- jours après rentrée pour inscription pédagogique
  grade_submission_deadline_days int default 15, -- jours après examen pour notes
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, academic_year_id)
);

-- RLS
alter table public.academic_years enable row level security;
alter table public.semesters enable row level security;
alter table public.faculties enable row level security;
alter table public.departments enable row level security;
alter table public.lmd_levels enable row level security;
alter table public.programs enable row level security;
alter table public.curriculum_versions enable row level security;
alter table public.ues enable row level security;
alter table public.ecs enable row level security;
alter table public.administrative_enrollments enable row level security;
alter table public.pedagogical_enrollments enable row level security;
alter table public.academic_rules enable row level security;

revoke all on public.academic_years, public.semesters, public.faculties,
  public.departments, public.lmd_levels, public.programs, public.curriculum_versions,
  public.ues, public.ecs, public.administrative_enrollments,
  public.pedagogical_enrollments, public.academic_rules
from anon, authenticated;

grant select, insert, update, delete on public.academic_years, public.semesters,
  public.faculties, public.departments, public.lmd_levels, public.programs,
  public.curriculum_versions, public.ues, public.ecs, public.administrative_enrollments,
  public.pedagogical_enrollments, public.academic_rules
to authenticated;

grant all on public.academic_years, public.semesters, public.faculties,
  public.departments, public.lmd_levels, public.programs, public.curriculum_versions,
  public.ues, public.ecs, public.administrative_enrollments,
  public.pedagogical_enrollments, public.academic_rules
to service_role;

-- Policies : isolation par school_id + rôles
-- Années académiques
create policy "school roles read academic_years" on public.academic_years
forall to authenticated using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director','admin','registrar','accountant')
  )
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin','registrar'))
);

-- Semestres
create policy "school roles read semesters" on public.semesters
forall to authenticated using (
  (select private.is_platform_admin())
  or (
    academic_year_id in (select id from public.academic_years where school_id = (select private.current_school_id()))
    and (select private.current_school_role()) in ('director','admin','registrar','accountant')
  )
) with check (
  (select private.is_platform_admin())
  or (
    academic_year_id in (select id from public.academic_years where school_id = (select private.current_school_id()))
    and (select private.current_school_role()) in ('director','admin','registrar')
  )
);

-- Facultés
create policy "school roles read faculties" on public.faculties
forall to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and is_active
      and (select private.current_school_role()) in ('director','admin','registrar','accountant'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin'))
);

-- Départements
create policy "school roles read departments" on public.departments
forall to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and is_active
      and (select private.current_school_role()) in ('director','admin','registrar','accountant'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin'))
);

-- Niveaux LMD
create policy "school roles read lmd_levels" on public.lmd_levels
forall to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin','registrar'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin'))
);

-- Programmes
create policy "school roles read programs" on public.programs
forall to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and is_active
      and (select private.current_school_role()) in ('director','admin','registrar','accountant'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin','registrar'))
);

-- Versions maquette
create policy "school roles read curriculum_versions" on public.curriculum_versions
forall to authenticated using (
  (select private.is_platform_admin())
  or (
    program_id in (select id from public.programs where school_id = (select private.current_school_id()))
    and (select private.current_school_role()) in ('director','admin','registrar')
  )
) with check (
  (select private.is_platform_admin())
  or (
    program_id in (select id from public.programs where school_id = (select private.current_school_id()))
    and (select private.current_school_role()) in ('director','admin','registrar')
  )
);

-- UE
create policy "school roles read ues" on public.ues
forall to authenticated using (
  (select private.is_platform_admin())
  or (
    curriculum_version_id in (select id from public.curriculum_versions where program_id in (select id from public.programs where school_id = (select private.current_school_id())))
    and (select private.current_school_role()) in ('director','admin','registrar','teacher')
  )
) with check (
  (select private.is_platform_admin())
  or (
    curriculum_version_id in (select id from public.curriculum_versions where program_id in (select id from public.programs where school_id = (select private.current_school_id())))
    and (select private.current_school_role()) in ('director','admin','registrar')
  )
);

-- EC
create policy "school roles read ecs" on public.ecs
forall to authenticated using (
  (select private.is_platform_admin())
  or (
    ue_id in (select id from public.ues where curriculum_version_id in (select id from public.curriculum_versions where program_id in (select id from public.programs where school_id = (select private.current_school_id()))))
    and (select private.current_school_role()) in ('director','admin','registrar','teacher')
  )
) with check (
  (select private.is_platform_admin())
  or (
    ue_id in (select id from public.ues where curriculum_version_id in (select id from public.curriculum_versions where program_id in (select id from public.programs where school_id = (select private.current_school_id()))))
    and (select private.current_school_role()) in ('director','admin','registrar')
  )
);

-- Inscriptions administratives
create policy "school roles read admin_enrollments" on public.administrative_enrollments
forall to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar','accountant'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin','registrar'))
);

-- Inscriptions pédagogiques
create policy "school roles read ped_enrollments" on public.pedagogical_enrollments
forall to authenticated using (
  (select private.is_platform_admin())
  or (
    administrative_enrollment_id in (select id from public.administrative_enrollments where school_id = (select private.current_school_id()))
    and (select private.current_school_role()) in ('director','admin','registrar','teacher')
  )
) with check (
  (select private.is_platform_admin())
  or (
    administrative_enrollment_id in (select id from public.administrative_enrollments where school_id = (select private.current_school_id()))
    and (select private.current_school_role()) in ('director','admin','registrar')
  )
);

-- Règles académiques
create policy "school roles read academic_rules" on public.academic_rules
forall to authenticated using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar'))
) with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin','registrar'))
);

-- Clés étrangères composites pour empêcher les références inter-écoles
alter table public.semesters
  add constraint semesters_academic_year_school_fk
  foreign key (academic_year_id) references public.academic_years(id) on delete cascade;

alter table public.departments
  add constraint departments_faculty_school_fk
  foreign key (faculty_id, school_id) references public.faculties (id, school_id) on delete restrict;

alter table public.programs
  add constraint programs_department_school_fk
  foreign key (department_id, school_id) references public.departments (id, school_id) on delete restrict;

alter table public.programs
  add constraint programs_lmd_level_school_fk
  foreign key (lmd_level_id, school_id) references public.lmd_levels (id, school_id) on delete restrict;

alter table public.curriculum_versions
  add constraint curriculum_versions_program_school_fk
  foreign key (program_id) references public.programs(id) on delete cascade;

alter table public.ues
  add constraint ues_curriculum_version_school_fk
  foreign key (curriculum_version_id) references public.curriculum_versions(id) on delete cascade;

alter table public.ues
  add constraint ues_semester_school_fk
  foreign key (semester_id) references public.semesters(id) on delete restrict;

alter table public.ecs
  add constraint ecs_ue_school_fk
  foreign key (ue_id) references public.ues(id) on delete cascade;

alter table public.administrative_enrollments
  add constraint admin_enrollments_student_school_fk
  foreign key (school_id, student_id) references public.students (school_id, id) on delete cascade;

alter table public.administrative_enrollments
  add constraint admin_enrollments_program_school_fk
  foreign key (school_id, program_id) references public.programs (school_id, id) on delete restrict;

alter table public.administrative_enrollments
  add constraint admin_enrollments_academic_year_school_fk
  foreign key (school_id, academic_year_id) references public.academic_years (school_id, id) on delete restrict;

alter table public.administrative_enrollments
  add constraint admin_enrollments_curriculum_version_school_fk
  foreign key (school_id, curriculum_version_id) references public.curriculum_versions (id, school_id) on delete restrict;

alter table public.pedagogical_enrollments
  add constraint ped_enrollments_admin_school_fk
  foreign key (administrative_enrollment_id) references public.administrative_enrollments(id) on delete cascade;

alter table public.pedagogical_enrollments
  add constraint ped_enrollments_ue_school_fk
  foreign key (ue_id) references public.ues(id) on delete cascade;

alter table public.pedagogical_enrollments
  add constraint ped_enrollments_semester_school_fk
  foreign key (semester_id) references public.semesters(id) on delete restrict;

alter table public.academic_rules
  add constraint academic_rules_school_fk
  foreign key (school_id) references public.schools(id) on delete restrict;

-- Index uniques composés pour isolation inter-écoles
create unique index academic_years_school_label_uidx on public.academic_years (school_id, label);
create unique index semesters_academic_year_number_uidx on public.semesters (academic_year_id, number);
create unique index faculties_school_name_uidx on public.faculties (school_id, name);
create unique index departments_school_name_uidx on public.departments (school_id, name);
create unique index lmd_levels_school_code_uidx on public.lmd_levels (school_id, code);
create unique index programs_school_code_uidx on public.programs (school_id, code);
create unique index curriculum_versions_program_version_uidx on public.curriculum_versions (program_id, version);
create unique index ues_curriculum_version_code_uidx on public.ues (curriculum_version_id, code);
create unique index ecs_ue_code_uidx on public.ecs (ue_id, code);

-- Audit triggers
drop trigger if exists audit_academic_years_changes on public.academic_years;
create trigger audit_academic_years_changes after insert or update or delete on public.academic_years
  for each row execute function private.audit_row_change();

drop trigger if exists audit_semesters_changes on public.semesters;
create trigger audit_semesters_changes after insert or update or delete on public.semesters
  for each row execute function private.audit_row_change();

drop trigger if exists audit_faculties_changes on public.faculties;
create trigger audit_faculties_changes after insert or update or delete on public.faculties
  for each row execute function private.audit_row_change();

drop trigger if exists audit_departments_changes on public.departments;
create trigger audit_departments_changes after insert or update or delete on public.departments
  for each row execute function private.audit_row_change();

drop trigger if exists audit_programs_changes on public.programs;
create trigger audit_programs_changes after insert or update or delete on public.programs
  for each row execute function private.audit_row_change();

drop trigger if exists audit_curriculum_versions_changes on public.curriculum_versions;
create trigger audit_curriculum_versions_changes after insert or update or delete on public.curriculum_versions
  for each row execute function private.audit_row_change();

drop trigger if exists audit_ues_changes on public.ues;
create trigger audit_ues_changes after insert or update or delete on public.ues
  for each row execute function private.audit_row_change();

drop trigger if exists audit_ecs_changes on public.ecs;
create trigger audit_ecs_changes after insert or update or delete on public.ecs
  for each row execute function private.audit_row_change();

drop trigger if exists audit_admin_enrollments_changes on public.administrative_enrollments;
create trigger audit_admin_enrollments_changes after insert or update or delete on public.administrative_enrollments
  for each row execute function private.audit_row_change();

drop trigger if exists audit_ped_enrollments_changes on public.pedagogical_enrollments;
create trigger audit_ped_enrollments_changes after insert or update or delete on public.pedagogical_enrollments
  for each row execute function private.audit_row_change();

drop trigger if exists audit_academic_rules_changes on public.academic_rules;
create trigger audit_academic_rules_changes after insert or update or delete on public.academic_rules
  for each row execute function private.audit_row_change();

commit;