-- Synthetic fixture completing the academic lifecycle seed. CI only: it runs
-- on an ephemeral PostgreSQL 17 service after `academic_structure_setup.sql`,
-- `academic_structure_seed.sql`, the academic-structure migrations and
-- `20261219000000_fix_academic_rules_and_identifiers.sql`.
--
-- It adds the identities, the enrollment and the draft academic rule that the
-- results pipeline needs, so the assertions can replay rule validation,
-- calculation, publication and modification end to end.

insert into auth.users (id) values
  ('90000000-0000-0000-0000-000000000001'), -- director of school A
  ('90000000-0000-0000-0000-000000000002'), -- teacher of school A
  ('90000000-0000-0000-0000-000000000003'), -- teacher of school B (cross-tenant)
  ('90000000-0000-0000-0000-000000000004') -- registrar of school A
on conflict (id) do nothing;

-- A draft rule seeded directly by this privileged SQL fixture. The application
-- creates the same draft through its API; only institutional validation records
-- rule_source/validated_at/validated_by.
insert into public.academic_rules (
  id, school_id, program_id, curriculum_version_id, academic_year_id,
  allow_credit_compensation, compensation_threshold, max_compensated_credits,
  allow_makeup_exams, makeup_grade_cap, allow_repeat_year, max_repeat_count,
  min_credits_to_progress, require_all_mandatory_ue, ue_validation_threshold,
  ec_validation_threshold, enrollment_deadline_days, grade_submission_deadline_days
) values (
  '59000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000001',
  '56000000-0000-0000-0000-000000000001',
  '57000000-0000-0000-0000-000000000001',
  '52000000-0000-0000-0000-000000000001',
  true, 10, 30, true, 12, true, 2, 30, true, 10, 10, 30, 10
) on conflict (id) do nothing;

-- Administrative and pedagogical enrollment of the legacy student.
insert into public.administrative_enrollments (
  id, school_id, student_id, program_id, academic_year_id, curriculum_version_id,
  enrollment_number, status
) values (
  '22000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000001',
  '56000000-0000-0000-0000-000000000001',
  '52000000-0000-0000-0000-000000000001',
  '57000000-0000-0000-0000-000000000001',
  'INS-2026-000001', 'active'
) on conflict (id) do nothing;

insert into public.pedagogical_enrollments (
  id, administrative_enrollment_id, ue_id, semester_id, status
) values (
  '5a000000-0000-0000-0000-000000000001',
  '22000000-0000-0000-0000-000000000001',
  '58000000-0000-0000-0000-000000000001',
  '53000000-0000-0000-0000-000000000001', 'enrolled'
) on conflict (id) do nothing;

-- An academic period so the rule and the results can be scoped.
insert into public.academic_periods (id, school_id, academic_year_id, code, label, period_type, start_date, end_date) values
  ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   '52000000-0000-0000-0000-000000000001', 'P1', 'Première période', 'semester', '2026-10-01', '2027-01-31'),
  ('60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
   '52000000-0000-0000-0000-000000000001', 'P2', 'Deuxième période', 'semester', '2027-02-01', '2027-07-31')
on conflict (id) do nothing;

-- An assessment component so a grade can be entered.
insert into public.assessment_components (id, school_id, curriculum_version_id, ue_id, code, label, coefficient, weight) values
  ('61000000-0000-0000-0000-000000000001',
   '10000000-0000-0000-0000-000000000001',
   '57000000-0000-0000-0000-000000000001',
   '58000000-0000-0000-0000-000000000001',
   'INFO-101-CC', 'Contrôle continu', 1, 100)
on conflict (id) do nothing;