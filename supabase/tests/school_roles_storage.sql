-- Read-only assertions for the existing Supabase Production project.
-- Run only after confirming that all prerequisite migrations are already installed.
-- These assertions inspect the installed authorization surface, not live user sessions;
-- this file creates no project, account or test data and performs no DML.

do $$
declare
  is_public boolean;
  required_policy text;
  schedule_trigger text;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'school_memberships' and column_name = 'teacher_id'
  ) then
    raise exception 'missing_school_memberships_teacher_id';
  end if;

  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'current_school_role'
  ) then
    raise exception 'missing_current_school_role';
  end if;

  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'current_teacher_id'
  ) then
    raise exception 'missing_current_teacher_id';
  end if;

  foreach required_policy in array array[
    'school staff read students',
    'school staff manage students',
    'school roles read courses',
    'school staff insert attendance',
    'finance roles read payments',
    'finance roles manage expenses',
    'school documents read own school',
    'school documents upload own school',
    'school documents update own school',
    'school documents delete own school'
  ] loop
    if not exists (
      select 1 from pg_policies
      where policyname = required_policy
    ) then
      raise exception 'missing_required_policy_%', required_policy;
    end if;
  end loop;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'payments'
      and policyname = 'finance roles read payments'
      and position('accountant' in coalesce(qual, '')) > 0
      and position('director' in coalesce(qual, '')) = 0
      and position('admin' in coalesce(qual, '')) = 0
  ) then
    raise exception 'payments_read_policy_must_be_accountant_only';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'payments'
      and policyname = 'finance roles manage payments'
      and position('accountant' in coalesce(qual, '')) > 0
      and position('accountant' in coalesce(with_check, '')) > 0
      and position('director' in coalesce(qual, '')) = 0
      and position('admin' in coalesce(qual, '')) = 0
      and position('director' in coalesce(with_check, '')) = 0
      and position('admin' in coalesce(with_check, '')) = 0
  ) then
    raise exception 'payments_manage_policy_must_be_accountant_only';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'expenses'
      and policyname = 'finance roles read expenses'
      and position('accountant' in coalesce(qual, '')) > 0
      and position('director' in coalesce(qual, '')) = 0
      and position('admin' in coalesce(qual, '')) = 0
  ) then
    raise exception 'expenses_read_policy_must_be_accountant_only';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'expenses'
      and policyname = 'finance roles manage expenses'
      and position('accountant' in coalesce(qual, '')) > 0
      and position('accountant' in coalesce(with_check, '')) > 0
      and position('director' in coalesce(qual, '')) = 0
      and position('admin' in coalesce(qual, '')) = 0
      and position('director' in coalesce(with_check, '')) = 0
      and position('admin' in coalesce(with_check, '')) = 0
  ) then
    raise exception 'expenses_manage_policy_must_be_accountant_only';
  end if;

  select public into is_public
  from storage.buckets where id = 'school-documents';
  if is_public is distinct from false then
    raise exception 'school_documents_bucket_must_be_private';
  end if;

  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'school_memberships'
      and c.relrowsecurity is true
  ) then
    raise exception 'school_memberships_rls_must_remain_enabled';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'attendance'
      and policyname = 'school staff insert attendance'
      and position('classe_id' in coalesce(with_check, '')) > 0
  ) then
    raise exception 'attendance_insert_policy_must_enforce_same_class';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'attendance'
      and policyname = 'school roles read attendance'
      and position('classe_id' in coalesce(qual, '')) > 0
  ) then
    raise exception 'attendance_select_policy_must_enforce_same_class';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'teacher_activities'
      and policyname = 'teacher activity insert scoped'
      and position('classe_id' in coalesce(with_check, '')) > 0
  ) then
    raise exception 'teacher_activity_insert_policy_must_enforce_assigned_class';
  end if;
  select pg_get_functiondef('private.prevent_course_schedule_conflicts()'::regprocedure)
    into schedule_trigger;
  if position('c.school_id = new.school_id' in schedule_trigger) = 0 then
    raise exception 'course_schedule_conflicts_must_be_scoped_to_school';
  end if;
  select pg_get_functiondef('private.audit_row_change()'::regprocedure)
    into schedule_trigger;
  if position('row_school_id' in schedule_trigger) = 0
     or position('private.current_school_role()' in schedule_trigger) = 0 then
    raise exception 'audit_trigger_must_preserve_school_and_school_role_context';
  end if;
end;
$$;
