-- Seed legacy academic rows before the generic structure migration so the
-- migration's LMD backfill can be asserted. CI only.
insert into public.lmd_levels (id, school_id, name, code, cycle_order, standard_duration_years) values
  ('51000000-0000-0000-0000-000000000001',
   '10000000-0000-0000-0000-000000000001', 'Licence', 'L', 1, 3);

insert into public.academic_years (id, school_id, label, start_date, end_date, is_current) values
  ('52000000-0000-0000-0000-000000000001',
   '10000000-0000-0000-0000-000000000001', '2026-2027', '2026-10-01', '2027-07-31', true);

insert into public.semesters (id, academic_year_id, number, label, start_date, end_date) values
  ('53000000-0000-0000-0000-000000000001',
   '52000000-0000-0000-0000-000000000001', 1, 'S1 2026-2027', '2026-10-01', '2027-01-31'),
  ('53000000-0000-0000-0000-000000000002',
   '52000000-0000-0000-0000-000000000001', 2, 'S2 2026-2027', '2027-02-01', '2027-07-31');

insert into public.faculties (id, school_id, name, code) values
  ('54000000-0000-0000-0000-000000000001',
   '10000000-0000-0000-0000-000000000001', 'Sciences et technologies', 'ST');

insert into public.departments (id, faculty_id, school_id, name, code) values
  ('55000000-0000-0000-0000-000000000001',
   '54000000-0000-0000-0000-000000000001',
   '10000000-0000-0000-0000-000000000001', 'Informatique', 'INFO');

-- Legacy LMD program: the migration must classify it explicitly as `lmd`.
insert into public.programs (
  id, school_id, department_id, lmd_level_id, name, code, degree_type,
  standard_duration_semesters, total_credits
) values (
  '56000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000001',
  '55000000-0000-0000-0000-000000000001',
  '51000000-0000-0000-0000-000000000001',
  'Licence Informatique', 'INFO-L', 'Licence', 6, 180
);

insert into public.curriculum_versions (
  id, school_id, program_id, version, academic_year_id, effective_from, total_credits, is_published
) values (
  '57000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000001',
  '56000000-0000-0000-0000-000000000001',
  '2026-v1', '52000000-0000-0000-0000-000000000001', '2026-10-01', 180, true
);

insert into public.ues (
  id, curriculum_version_id, semester_id, code, name, credits, is_mandatory
) values (
  '58000000-0000-0000-0000-000000000001',
  '57000000-0000-0000-0000-000000000001',
  '53000000-0000-0000-0000-000000000001',
  'INFO-101', 'Algorithmique', 6, true
);
