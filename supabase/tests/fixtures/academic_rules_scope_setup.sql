-- Synthetic schema for academic-rule scope tests; CI only.
create schema auth;
create schema private;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
create table auth.users (id uuid primary key);
create table public.academic_years (id uuid primary key, school_id uuid not null, label text not null, unique (school_id, label));
create table public.programs (id uuid primary key, school_id uuid not null);
create table public.curriculum_versions (id uuid primary key, program_id uuid not null, academic_year_id uuid not null);
create table public.academic_rules (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null, academic_year_id uuid not null,
 allow_credit_compensation boolean not null default false, compensation_threshold numeric(3,1) default 10.0,
 max_compensated_credits int default 0, allow_makeup_exams boolean not null default true,
 makeup_grade_cap numeric(3,1) default 12.0, allow_repeat_year boolean not null default true,
 max_repeat_count int default 1, min_credits_to_progress int default 0,
 require_all_mandatory_ue boolean not null default true, ue_validation_threshold numeric(3,1) default 10.0,
 ec_validation_threshold numeric(3,1) default 10.0, enrollment_deadline_days int default 30,
 grade_submission_deadline_days int default 15, created_at timestamptz default now(), updated_at timestamptz default now(),
 unique (school_id, academic_year_id)
);
insert into public.academic_years values
 ('10000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','2026-2027'),
 ('10000000-0000-0000-0000-000000000002','bbbbbbbb-0000-0000-0000-000000000002','2026-2027'),
 ('10000000-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-000000000001','2027-2028');
insert into public.programs values
 ('20000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001'),
 ('20000000-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001'),
 ('20000000-0000-0000-0000-000000000003','bbbbbbbb-0000-0000-0000-000000000002');
insert into public.curriculum_versions values
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001'),
 ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001'),
 ('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002');
insert into public.academic_rules (school_id, academic_year_id)
values ('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001');