-- Defect detection for the academic model. This script MUST fail on a schema
-- without `20261219000000_fix_academic_rules_and_identifiers.sql`, and pass
-- afterwards. The CI job `postgres-academic-structure` runs it before the
-- corrective migration as a gate, exactly like `postgres-activity-validation`.
--
-- Each check states, in a comment, the defect it detects.

do $$
declare
  rule_id constant uuid := '59000000-0000-0000-0000-000000000001';
  v_active bigint;
begin
  -- DETECT 1 — no code path can activate an academic rule.
  -- `20261202130000` keeps every new rule inactive until a formal
  -- institutional validation records rule_source/validated_at/validated_by, and
  -- revokes every write on the table from `authenticated`. Without an
  -- authorised activation surface, every rule stays a draft and
  -- `POST /student-results` answers 422 regles_academiques_inactives forever.
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'validate_academic_rule'
  ) then
    raise exception 'DEFECT: no private.validate_academic_rule() — an academic rule can never become active';
  end if;

  -- DETECT 2 — the results scope constraint treats NULLs as distinct.
  -- Two concurrent calculations for a period-less (annual) result both found
  -- "no previous result" and both inserted revision 1.
  if not exists (
    select 1
    from pg_index i
    join pg_class c on c.oid = i.indrelid
    where c.relname = 'student_results'
      and i.indisunique
      and i.indnullsnotdistinct
  ) then
    raise exception 'DEFECT: student_results has no NULLS NOT DISTINCT unique index — concurrent annual calculations both insert revision 1';
  end if;

  -- DETECT 3 — a result that carries a decision weight is deletable, and the
  -- `student_result_changes` audit trail is ON DELETE CASCADE from it.
  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    where c.relname = 'student_results'
      and t.tgname = 'student_results_guard_deletion'
      and not t.tgisinternal
      and (t.tgtype & 8) > 0
      and (t.tgtype & 2) > 0
  ) then
    raise exception 'DEFECT: no BEFORE DELETE guard on student_results — a validated/published result can be deleted with its history';
  end if;

  -- DETECT 4 — the backfill does not reconcile with existing matricules.
  -- The loop restarts at the counter value (or 1) without ever looking at the
  -- matricules already present, so the first legacy value aborts the whole
  -- backfill and every later INSERT fails on the unique index.
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'backfill_student_matricules'
      and pg_get_functiondef(p.oid) not like '%substring(matricule from%'
  ) then
    raise exception 'DEFECT: backfill_student_matricules() never reconciles with existing matricules';
  end if;

  -- DETECT 5 — the matricule immutability guard does not require its marker.
  -- `current_setting(..., true)` returns NULL when the GUC is unset, and
  -- `if not (null)` is not taken, so a NULL matricule can be set to an
  -- arbitrary value in a plain session.
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'assign_student_identifiers'
      and pg_get_functiondef(p.oid) like '%current_setting(''univia.matricule_backfill'', true) = ''on''%'
      and pg_get_functiondef(p.oid) not like '%coalesce(current_setting(''univia.matricule_backfill'', true), ''off'')%'
  ) then
    raise exception 'DEFECT: the matricule immutability guard is bypassed when the backfill GUC is unset';
  end if;

  raise notice 'academic_structure_defects: no defect detected — corrective migration applied';
end $$;