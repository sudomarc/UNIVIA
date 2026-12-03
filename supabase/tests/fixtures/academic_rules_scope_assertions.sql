-- Verify legacy preservation, program/version scope, no implicit rules, and protected activation.
DO $$
DECLARE
 v_legacy public.academic_rules%rowtype;
 v_new public.academic_rules%rowtype;
BEGIN
 select * into v_legacy from public.academic_rules where program_id is null;
 if not found or v_legacy.is_active or v_legacy.curriculum_version_id is not null then raise exception 'legacy_rule_must_be_preserved_inactive'; end if;
 if (select column_default from information_schema.columns where table_schema='public' and table_name='academic_rules' and column_name='allow_makeup_exams') is not null then raise exception 'makeup_rule_default_must_be_removed'; end if;
 if (select column_default from information_schema.columns where table_schema='public' and table_name='academic_rules' and column_name='compensation_threshold') is not null then raise exception 'threshold_default_must_be_removed'; end if;

 insert into public.academic_rules (school_id, academic_year_id, program_id, curriculum_version_id, allow_credit_compensation, compensation_threshold, max_compensated_credits, allow_makeup_exams, makeup_grade_cap, allow_repeat_year, max_repeat_count, min_credits_to_progress, require_all_mandatory_ue, ue_validation_threshold, ec_validation_threshold, enrollment_deadline_days, grade_submission_deadline_days)
 values ('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',false,10,0,false,12,false,0,0,true,10,10,30,15)
 returning * into v_new;
 if v_new.is_active then raise exception 'new_rule_must_be_inactive'; end if;

 -- A second program in the same school and year can have its own rules.
 insert into public.academic_rules (school_id, academic_year_id, program_id, curriculum_version_id, allow_credit_compensation, compensation_threshold, max_compensated_credits, allow_makeup_exams, makeup_grade_cap, allow_repeat_year, max_repeat_count, min_credits_to_progress, require_all_mandatory_ue, ue_validation_threshold, ec_validation_threshold, enrollment_deadline_days, grade_submission_deadline_days)
 values ('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002',false,10,0,false,12,false,0,0,true,10,10,30,15);

 -- Cross-school and mismatched version references must fail.
 begin
   insert into public.academic_rules (school_id, academic_year_id, program_id, curriculum_version_id, allow_credit_compensation, compensation_threshold, max_compensated_credits, allow_makeup_exams, makeup_grade_cap, allow_repeat_year, max_repeat_count, min_credits_to_progress, require_all_mandatory_ue, ue_validation_threshold, ec_validation_threshold, enrollment_deadline_days, grade_submission_deadline_days) values ('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000003',false,10,0,false,12,false,0,0,true,10,10,30,15);
   raise exception 'cross_school_program_unexpectedly_succeeded';
 exception when foreign_key_violation then null; end;
 begin
   insert into public.academic_rules (school_id, academic_year_id, program_id, curriculum_version_id, allow_credit_compensation, compensation_threshold, max_compensated_credits, allow_makeup_exams, makeup_grade_cap, allow_repeat_year, max_repeat_count, min_credits_to_progress, require_all_mandatory_ue, ue_validation_threshold, ec_validation_threshold, enrollment_deadline_days, grade_submission_deadline_days) values ('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002',false,10,0,false,12,false,0,0,true,10,10,30,15);
   raise exception 'mismatched_program_version_unexpectedly_succeeded';
 exception when foreign_key_violation then null; end;
 begin
   insert into public.academic_rules (school_id, academic_year_id, program_id, curriculum_version_id, allow_credit_compensation, compensation_threshold, max_compensated_credits, allow_makeup_exams, makeup_grade_cap, allow_repeat_year, max_repeat_count, min_credits_to_progress, require_all_mandatory_ue, ue_validation_threshold, ec_validation_threshold, enrollment_deadline_days, grade_submission_deadline_days) values ('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',false,10,0,false,12,false,0,0,true,10,10,30,15);
   raise exception 'cross_school_year_unexpectedly_succeeded';
 exception when foreign_key_violation then null; end;

 if has_column_privilege('authenticated','public.academic_rules','is_active','INSERT') or has_column_privilege('authenticated','public.academic_rules','validated_by','INSERT') then
   raise exception 'authenticated_must_not_activate_or_validate_rules';
 end if;
 if has_table_privilege('authenticated','public.academic_rules','UPDATE') or has_table_privilege('authenticated','public.academic_rules','DELETE') then raise exception 'authenticated_must_not_update_or_delete_rule_history'; end if;

 begin
   insert into public.academic_rules (school_id, academic_year_id, program_id, curriculum_version_id, is_active)
   values ('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',true);
   raise exception 'unvalidated_rule_activation_unexpectedly_succeeded';
 exception when check_violation or insufficient_privilege then null; end;
 begin
   insert into public.academic_rules (school_id, academic_year_id) values ('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001');
   raise exception 'new_unscoped_rule_unexpectedly_succeeded';
 exception when check_violation then null; end;
 begin
   insert into public.academic_rules (school_id, academic_year_id, program_id, curriculum_version_id) values ('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001');
   raise exception 'incomplete_rule_unexpectedly_succeeded';
 exception when check_violation then null; end;
 begin
   insert into public.academic_rules (school_id, academic_year_id, program_id, curriculum_version_id, allow_credit_compensation, compensation_threshold, max_compensated_credits, allow_makeup_exams, makeup_grade_cap, allow_repeat_year, max_repeat_count, min_credits_to_progress, require_all_mandatory_ue, ue_validation_threshold, ec_validation_threshold, enrollment_deadline_days, grade_submission_deadline_days)
   values ('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',false,10,0,false,12,false,0,0,true,10,10,30,15);
   raise exception 'mismatched_version_year_unexpectedly_succeeded';
 exception when foreign_key_violation then null; end;
 begin
   insert into public.academic_rules (school_id, academic_year_id, program_id, curriculum_version_id, allow_credit_compensation, compensation_threshold, max_compensated_credits, allow_makeup_exams, makeup_grade_cap, allow_repeat_year, max_repeat_count, min_credits_to_progress, require_all_mandatory_ue, ue_validation_threshold, ec_validation_threshold, enrollment_deadline_days, grade_submission_deadline_days)
   values ('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',true,null,0,false,12,false,0,0,true,10,10,30,15);
   raise exception 'null_numeric_rule_unexpectedly_succeeded';
 exception when check_violation then null; end;
 begin
   insert into public.academic_rules (school_id, academic_year_id, program_id, curriculum_version_id, allow_credit_compensation, compensation_threshold, max_compensated_credits, allow_makeup_exams, makeup_grade_cap, allow_repeat_year, max_repeat_count, min_credits_to_progress, require_all_mandatory_ue, ue_validation_threshold, ec_validation_threshold, enrollment_deadline_days, grade_submission_deadline_days)
   values ('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',true,21,0,false,12,false,0,0,true,10,10,30,15);
   raise exception 'out_of_range_rule_unexpectedly_succeeded';
 exception when check_violation then null; end;
END;
$$;