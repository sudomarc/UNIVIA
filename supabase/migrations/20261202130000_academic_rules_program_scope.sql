-- Scope academic rules to a program and curriculum version; keep every new rule inactive until formally validated.
begin;

alter table public.programs
  add constraint programs_id_school_unique unique (id, school_id);
alter table public.curriculum_versions
  add constraint curriculum_versions_id_program_unique unique (id, program_id),
  add constraint curriculum_versions_id_year_program_unique unique (id, academic_year_id, program_id);
alter table public.academic_years
  add constraint academic_years_id_school_unique unique (id, school_id);

alter table public.academic_rules
  add column program_id uuid,
  add column curriculum_version_id uuid,
  add column is_active boolean not null default false,
  add column rule_source text,
  add column validated_at timestamptz,
  add column validated_by uuid references auth.users(id) on delete restrict;

alter table public.academic_rules
  drop constraint if exists academic_rules_school_id_academic_year_id_key;

alter table public.academic_rules
  add constraint academic_rules_program_school_fk
    foreign key (program_id, school_id) references public.programs(id, school_id) on delete restrict,
  add constraint academic_rules_version_program_fk
    foreign key (curriculum_version_id, academic_year_id, program_id) references public.curriculum_versions(id, academic_year_id, program_id) on delete restrict,
  add constraint academic_rules_year_school_fk
    foreign key (academic_year_id, school_id) references public.academic_years(id, school_id) on delete restrict,
  add constraint academic_rules_program_version_pair_check
    check ((program_id is null and curriculum_version_id is null) or (program_id is not null and curriculum_version_id is not null)),
  add constraint academic_rules_active_requires_validation_check
    check (not is_active or (program_id is not null and curriculum_version_id is not null and length(btrim(coalesce(rule_source, ''))) > 0 and validated_at is not null and validated_by is not null));

create unique index academic_rules_program_version_year_unique
  on public.academic_rules (school_id, program_id, curriculum_version_id, academic_year_id)
  where program_id is not null;

-- Remove defaults that silently invent institutional rules. API callers must provide every value.
alter table public.academic_rules
  alter column allow_credit_compensation drop default,
  alter column allow_credit_compensation drop not null,
  alter column compensation_threshold drop default,
  alter column max_compensated_credits drop default,
  alter column allow_makeup_exams drop default,
  alter column allow_makeup_exams drop not null,
  alter column makeup_grade_cap drop default,
  alter column allow_repeat_year drop default,
  alter column allow_repeat_year drop not null,
  alter column max_repeat_count drop default,
  alter column min_credits_to_progress drop default,
  alter column require_all_mandatory_ue drop default,
  alter column require_all_mandatory_ue drop not null,
  alter column ue_validation_threshold drop default,
  alter column ec_validation_threshold drop default,
  alter column enrollment_deadline_days drop default,
  alter column grade_submission_deadline_days drop default;

alter table public.academic_rules
  add constraint academic_rules_complete_values_check check (
    program_id is null or (
      allow_credit_compensation is not null and compensation_threshold is not null and compensation_threshold between 0 and 20 and
      max_compensated_credits is not null and max_compensated_credits between 0 and 300 and allow_makeup_exams is not null and
      makeup_grade_cap is not null and makeup_grade_cap between 0 and 20 and allow_repeat_year is not null and
      max_repeat_count is not null and max_repeat_count between 0 and 20 and min_credits_to_progress is not null and min_credits_to_progress between 0 and 300 and
      require_all_mandatory_ue is not null and ue_validation_threshold is not null and ue_validation_threshold between 0 and 20 and
      ec_validation_threshold is not null and ec_validation_threshold between 0 and 20 and enrollment_deadline_days is not null and enrollment_deadline_days between 0 and 365 and
      grade_submission_deadline_days is not null and grade_submission_deadline_days between 0 and 365
    )
  );

create or replace function private.require_program_scoped_academic_rule()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.program_id is null or new.curriculum_version_id is null then
    raise exception 'new academic rules must be scoped to a program and curriculum version' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.require_program_scoped_academic_rule() from public, anon, authenticated;
drop trigger if exists academic_rules_require_program_scope on public.academic_rules;
create trigger academic_rules_require_program_scope
before insert on public.academic_rules
for each row execute function private.require_program_scoped_academic_rule();
-- Clients may create drafts but cannot mark them active or forge validation metadata.
revoke insert, update, delete on public.academic_rules from authenticated;
grant insert (
  school_id, program_id, curriculum_version_id, academic_year_id,
  allow_credit_compensation, compensation_threshold, max_compensated_credits,
  allow_makeup_exams, makeup_grade_cap, allow_repeat_year, max_repeat_count,
  min_credits_to_progress, require_all_mandatory_ue, ue_validation_threshold,
  ec_validation_threshold, enrollment_deadline_days, grade_submission_deadline_days
) on public.academic_rules to authenticated;

comment on column public.academic_rules.is_active is 'False until an authorized institutional validation is recorded.';
comment on column public.academic_rules.program_id is 'Academic rules are scoped to one program; NULL is retained only for legacy inactive records.';

commit;