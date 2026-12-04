-- Assertions for the generic academic structure and student identifier
-- migrations. Synthetic data only; run against an ephemeral PostgreSQL service.
do $$
declare
  v_program public.programs%rowtype;
  v_custom public.programs%rowtype;
  v_student public.students%rowtype;
  v_second public.students%rowtype;
  v_legacy public.students%rowtype;
  v_period public.academic_periods%rowtype;
  v_group public.student_groups%rowtype;
  v_path public.student_academic_paths%rowtype;
  v_version uuid;
  v_cycles int;
  v_admin uuid;
  v_result public.student_results%rowtype;
  v_old_qr text;
  v_new_qr text;
  v_pending jsonb;
  v_backfill jsonb;
  v_history int;
begin
  -- Legacy LMD programs are classified explicitly and keep their LMD level.
  select * into v_program from public.programs where id = '56000000-0000-0000-0000-000000000001';
  if v_program.structure_model <> 'lmd' then raise exception 'legacy_lmd_program_must_be_backfilled_as_lmd'; end if;
  if v_program.lmd_level_id is null then raise exception 'legacy_lmd_level_must_be_preserved'; end if;

  -- Historical LMD maquettes stay readable and are not recalculated by the migration.
  if (select total_credits from public.curriculum_versions
      where id = '57000000-0000-0000-0000-000000000001') <> 180 then
    raise exception 'legacy_curriculum_credits_must_be_preserved';
  end if;
  if (select credits from public.ues
      where id = '58000000-0000-0000-0000-000000000001') <> 6 then
    raise exception 'legacy_ue_credits_must_be_preserved';
  end if;
  if (select semester_id from public.ues
      where id = '58000000-0000-0000-0000-000000000001') is distinct from
     '53000000-0000-0000-0000-000000000001' then
    raise exception 'legacy_ue_semester_must_be_preserved';
  end if;

  -- A non-LMD program can omit LMD level, credits and standard semesters.
  insert into public.programs (
    school_id, department_id, lmd_level_id, name, code, degree_type,
    structure_model, structure_config, duration_periods, total_credits
  ) values (
    '10000000-0000-0000-0000-000000000001',
    '55000000-0000-0000-0000-000000000001',
    null, 'BTS Informatique', 'BTSINFO', 'BTS', 'bts', '{"stages":true}'::jsonb, 4, null
  ) returning * into v_custom;

  if v_custom.structure_model <> 'bts' or v_custom.lmd_level_id is not null
     or v_custom.total_credits is not null or v_custom.duration_periods <> 4 then
    raise exception 'non_lmd_program_must_not_require_lmd_fields';
  end if;

  -- LMD and non-LMD structures must coexist in the same establishment.
  select count(*) into v_cycles
  from public.programs
  where school_id = '10000000-0000-0000-0000-000000000001'
    and structure_model in ('lmd', 'bts');
  if v_cycles < 2 then
    raise exception 'lmd_and_non_lmd_programs_must_coexist_in_the_same_school';
  end if;

  begin
    insert into public.programs (
      school_id, department_id, name, code, degree_type, structure_config
    ) values (
      '10000000-0000-0000-0000-000000000001',
      '55000000-0000-0000-0000-000000000001',
      'Sans modèle', 'NOMODEL', 'Certificat', '{}'::jsonb
    );
    raise exception 'program_without_structure_model_unexpectedly_succeeded';
  exception when not_null_violation then null;
  end;

  -- Generic cycles, levels and non-semester periods.
  insert into public.academic_cycles (id, school_id, code, name, structure_model, sort_order)
  values ('61000000-0000-0000-0000-000000000001',
          '10000000-0000-0000-0000-000000000001', 'TECH', 'Cycle technique', 'bts', 1);

  insert into public.academic_levels (id, school_id, cycle_id, program_id, code, name, sort_order)
  values ('62000000-0000-0000-0000-000000000001',
          '10000000-0000-0000-0000-000000000001',
          '61000000-0000-0000-0000-000000000001', v_custom.id, 'BTS1', 'Première année BTS', 1);

  insert into public.academic_periods (
    id, school_id, academic_year_id, program_id, level_id, code, label,
    period_type, sequence, start_date, end_date
  ) values (
    '63000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    '52000000-0000-0000-0000-000000000001', v_custom.id,
    '62000000-0000-0000-0000-000000000001',
    'T1', 'Premier trimestre', 'trimester', 1, '2026-10-01', '2026-12-20'
  ) returning * into v_period;

  if v_period.period_type <> 'trimester' or v_period.program_id <> v_custom.id then
    raise exception 'custom_period_must_be_stored_without_semester';
  end if;

  -- Curriculum credits are optional for non-ECTS models.
  insert into public.curriculum_versions (
    id, school_id, program_id, version, academic_year_id, effective_from, total_credits, is_published
  ) values (
    '64000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001', v_custom.id,
    '2026-v1', '52000000-0000-0000-0000-000000000001', '2026-10-01', null, true
  ) returning id into v_version;

  -- Groups and academic paths are distinct from enrollment records.
  insert into public.student_groups (
    id, school_id, academic_year_id, program_id, level_id, curriculum_version_id, code, name, capacity
  ) values (
    '65000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    '52000000-0000-0000-0000-000000000001', v_custom.id,
    '62000000-0000-0000-0000-000000000001', v_version, 'BTS1-A', 'Groupe A', 40
  ) returning * into v_group;

  -- Integration insert exercises the permanent identifier trigger.
  insert into public.students (school_id, nom, prenom)
  values ('10000000-0000-0000-0000-000000000001', 'Nouvelle', 'Étudiante')
  returning * into v_second;

  if v_second.matricule is null or v_second.code_qr is null then
    raise exception 'new_student_must_receive_server_identifiers';
  end if;

  insert into public.student_academic_paths (
    id, school_id, student_id, program_id, entry_academic_year_id, entry_level_id
  ) values (
    '66000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    v_second.id, v_custom.id,
    '52000000-0000-0000-0000-000000000001',
    '62000000-0000-0000-0000-000000000001'
  ) returning * into v_path;

  insert into public.student_group_memberships (school_id, group_id, student_id)
  values ('10000000-0000-0000-0000-000000000001', v_group.id, v_second.id);

  if not exists (
    select 1 from public.student_group_memberships
    where group_id = v_group.id and student_id = v_second.id
  ) then
    raise exception 'group_membership_must_be_recorded';
  end if;

  -- Academic rules remain effective by date and period.
  insert into public.academic_rules (
    school_id, academic_year_id, program_id, curriculum_version_id,
    allow_credit_compensation, compensation_threshold, max_compensated_credits,
    allow_makeup_exams, makeup_grade_cap, allow_repeat_year, max_repeat_count,
    min_credits_to_progress, require_all_mandatory_ue,
    ue_validation_threshold, ec_validation_threshold,
    enrollment_deadline_days, grade_submission_deadline_days,
    academic_period_id, effective_from, effective_to
  ) values (
    '10000000-0000-0000-0000-000000000001',
    '52000000-0000-0000-0000-000000000001', v_custom.id, v_version,
    false, 10, 0, true, 12, true, 1, 0, true, 10, 10, 30, 15,
    v_period.id, '2026-10-01', '2026-12-20'
  );

  -- LMD enrollment and assessment remain usable for an LMD program.
  insert into public.administrative_enrollments (
    id, school_id, student_id, program_id, academic_year_id, curriculum_version_id, enrollment_number
  ) values (
    '67000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001', v_second.id,
    '56000000-0000-0000-0000-000000000001',
    '52000000-0000-0000-0000-000000000001',
    '57000000-0000-0000-0000-000000000001', 'UCAO-2026-00002'
  ) returning id into v_admin;

  insert into public.pedagogical_enrollments (
    administrative_enrollment_id, ue_id, semester_id
  ) values (v_admin, '58000000-0000-0000-0000-000000000001', '53000000-0000-0000-0000-000000000001');

  -- A published result cannot be altered silently.
  insert into public.student_results (
    id, school_id, administrative_enrollment_id, student_id, academic_year_id,
    semester_id, status, average, credits_earned, decision, revision
  ) values (
    '68000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001', v_admin, v_second.id,
    '52000000-0000-0000-0000-000000000001',
    '53000000-0000-0000-0000-000000000001', 'published', 12, 6, 'admitted', 1
  ) returning * into v_result;

  begin
    update public.student_results set average = 14 where id = v_result.id;
    raise exception 'published_result_change_without_reason_unexpectedly_succeeded';
  exception when invalid_parameter_value then null;
  end;

  perform set_config('univia.result_change_reason', 'Correction après délibération', true);
  update public.student_results set average = 14 where id = v_result.id;
  perform set_config('univia.result_change_reason', '', true);

  if not exists (
    select 1 from public.student_result_changes
    where result_id = v_result.id and reason = 'Correction après délibération'
  ) then
    raise exception 'published_result_change_must_be_historized';
  end if;

  -- Controlled backfill: dry-run first, then one-time assignment, then permanence.
  perform set_config('univia.platform_admin', 'off', true);
  perform set_config('univia.current_school_id', '10000000-0000-0000-0000-000000000001', true);
  perform set_config('univia.current_school_role', 'director', true);

  select private.backfill_student_matricules(
    '10000000-0000-0000-0000-000000000001', true
  ) into v_pending;
  if coalesce((v_pending->>'pending')::int, -1) < 1
     or coalesce((v_pending->>'assigned')::int, -1) <> 0 then
    raise exception 'backfill_dry_run_must_report_legacy_rows_without_writing';
  end if;

  select * into v_legacy from public.students where id = '20000000-0000-0000-0000-000000000001';
  if v_legacy.matricule is not null then
    raise exception 'dry_run_must_not_assign_a_matricule';
  end if;

  select private.backfill_student_matricules(
    '10000000-0000-0000-0000-000000000001', false
  ) into v_backfill;
  if coalesce((v_backfill->>'assigned')::int, -1) < 1 then
    raise exception 'backfill_must_assign_legacy_matricules';
  end if;

  select * into v_legacy from public.students where id = '20000000-0000-0000-0000-000000000001';
  if v_legacy.matricule is null then raise exception 'legacy_matricule_must_be_assigned'; end if;
  if not exists (
    select 1 from public.student_matricule_assignments
    where student_id = v_legacy.id and matricule = v_legacy.matricule and source = 'backfill'
  ) then
    raise exception 'backfill_must_be_recorded_in_history';
  end if;

  begin
    update public.students set matricule = 'UNV-999999' where id = v_legacy.id;
    raise exception 'matricule_change_after_backfill_unexpectedly_succeeded';
  exception when invalid_parameter_value then null;
  end;

  -- A later student must not reuse the backfilled matricule.
  insert into public.students (school_id, nom)
  values ('10000000-0000-0000-0000-000000000001', 'Troisième étudiante')
  returning * into v_student;
  if v_student.matricule = v_legacy.matricule then
    raise exception 'matricule_sequence_must_not_reuse_backfilled_numbers';
  end if;

  -- Duplicate matricule assignment is rejected by the tenant-unique history rule.
  begin
    insert into public.student_matricule_assignments (
      school_id, student_id, matricule, source
    ) values (
      '10000000-0000-0000-0000-000000000001', v_student.id, v_legacy.matricule, 'backfill'
    );
    raise exception 'duplicate_matricule_assignment_unexpectedly_succeeded';
  exception when unique_violation then null;
  end;

  -- Opaque QR rotation revokes the previous token and issues a fresh one.
  v_old_qr := v_legacy.code_qr;
  update public.students set code_qr = 'CLIENT-REQUESTED-TOKEN' where id = v_legacy.id
  returning code_qr into v_new_qr;
  if v_new_qr = v_old_qr or v_new_qr !~ '^UV-[A-F0-9]{32}$' then
    raise exception 'rotation_must_issue_a_fresh_opaque_qr';
  end if;
  if not exists (
    select 1 from public.student_qr_token_history
    where student_id = v_legacy.id and token_hash = md5(v_old_qr)
  ) then
    raise exception 'rotated_token_must_be_revoked_and_recorded';
  end if;

  -- Scans are journaled by digest only and cross-tenant writes are rejected.
  perform private.log_student_qr_scan(
    '10000000-0000-0000-0000-000000000001', 'SCAN-TOKEN-RAW', 'valid',
    'qr_verifie', 'pwa', v_legacy.id
  );

  if not exists (
    select 1 from public.student_qr_scan_log
    where student_id = v_legacy.id and token_hash = md5('SCAN-TOKEN-RAW')
  ) then
    raise exception 'valid_scan_must_be_journaled';
  end if;
  if exists (select 1 from public.student_qr_scan_log where token_hash = 'SCAN-TOKEN-RAW') then
    raise exception 'raw_qr_token_must_never_be_stored';
  end if;

  begin
    perform private.log_student_qr_scan(
      '10000000-0000-0000-0000-000000000002', 'CROSS', 'invalid', 'qr_inconnu', 'api', null
    );
    raise exception 'cross_tenant_scan_log_unexpectedly_succeeded';
  exception when insufficient_privilege then null;
  end;

  insert into public.student_qr_scan_log (
    school_id, token_hash, outcome, reason, source
  ) values (
    '10000000-0000-0000-0000-000000000002', md5('OTHER'), 'invalid', 'qr_inconnu', 'api'
  );

  insert into public.academic_cycles (school_id, code, name)
  values ('10000000-0000-0000-0000-000000000002', 'CYCLEB', 'Cycle B');

  -- Internal history tables are read-only for authenticated clients.
  if has_table_privilege('authenticated', 'public.student_result_changes', 'INSERT') then
    raise exception 'authenticated_must_not_forge_result_history';
  end if;
  if has_table_privilege('authenticated', 'public.student_qr_scan_log', 'INSERT') then
    raise exception 'authenticated_must_not_insert_scan_logs_directly';
  end if;
end;
$$;

set role authenticated;
select set_config('univia.platform_admin', 'off', false);
select set_config('univia.current_school_id', '10000000-0000-0000-0000-000000000001', false);
select set_config('univia.current_school_role', 'director', false);

do $$
declare
  v_cycles int;
  v_scans int;
  v_matricules int;
begin
  select count(*) into v_cycles from public.academic_cycles;
  if v_cycles <> 1 then raise exception 'academic cycles must be tenant isolated, got %', v_cycles; end if;

  select count(*) into v_scans from public.student_qr_scan_log;
  if v_scans <> 1 then raise exception 'scan journal must be tenant isolated, got %', v_scans; end if;

  select count(*) into v_matricules from public.student_matricule_assignments;
  if v_matricules < 2 then raise exception 'matricule history must be tenant scoped, got %', v_matricules; end if;
end;
$$;

reset role;
