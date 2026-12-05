-- UNIVIA — P0 tenant isolation: remove every platform DEV RLS bypass.
--
-- Issue #309 ([P0] Supprimer les bypass Super Admin des RLS sur les données scolaires)
--
-- What this migration does
--   * re-asserts that private.is_platform_admin() evaluates to false and revokes
--     its EXECUTE grant from the client roles, so any policy that still calls it
--     fails closed instead of granting access;
--   * drops the single policy whose whole predicate was the platform bypass
--     ("platform admins manage applications" on public.applications);
--   * rewrites every remaining public/storage policy whose expression contained
--     `private.is_platform_admin() OR <tenant control>` into the tenant-scoped
--     `<tenant control>` alone, so no permissive policy can widen access;
--   * hardens the settings view and RPC that ran with owner privileges;
--   * closes a missing WITH CHECK on public.student_credit_usages.
--
-- Every statement is guarded by a table/view/function existence check, so the
-- same file applies to:
--   * a synthetic base carrying the complete ordered migration chain (the CI
--     job postgres-tenant-isolation), and
--   * a synthetic base carrying only the eight migrations recorded in the
--     Production history (the Production-parity run), where most of the
--     academic, admissions and finance tables simply do not exist yet.
--
-- The predicates are taken from the schema produced by the full ordered
-- migration chain on a synthetic PostgreSQL 17 database (see
-- supabase/tests/fixtures/tenant_isolation_full_setup.sql), not from string
-- matching in the migration sources. Each rewrite is a pure removal of a
-- constant-false OR operand, so it preserves the tenant semantics exactly.
--
-- Platform metadata access (schools, memberships, subscriptions, settings,
-- plans, notification templates, audit log) is unchanged: those platform
-- endpoints use the server-side service-role client after requirePlatformDev,
-- and the platform-commercial tables keep their explicit DEV policies.
--
-- Rollback / forward-fix
--   * Forward fix: run the next additive migration; this file is idempotent and
--     can be replayed safely.
--   * Rollback: no destructive operation is performed. Restoring the previous
--     behaviour would mean re-adding `(select private.is_platform_admin()) or`
--     to exactly the policies listed below and re-granting EXECUTE — that is
--     precisely the bypass this issue forbids, so rollback is intentionally not
--     scripted. If a legitimate platform need appears, it must be delivered as
--     an explicit, scoped, time-bound and audited workflow (see
--     20261201130000_temporary_support_access.sql and issue #243), never as an
--     implicit role bypass.
--
-- NOT applied to Production by this commit: any remote application requires an
-- explicit maintainer authorisation, a verified backup, a rollback plan and a
-- human review.

begin;

-- ---------------------------------------------------------------------------
-- 1. Neutralise the platform bypass function itself.
-- ---------------------------------------------------------------------------
create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select false
$$;

comment on function private.is_platform_admin() is
  'Disabled by default: platform DEV has no direct tenant RLS bypass. Any future support workflow must be explicit, scoped, time-bound and audited.';

-- Removing the EXECUTE grant is the fail-closed guard: a policy that still
-- references this function will raise at execution time instead of silently
-- evaluating to a constant. SECURITY DEFINER functions owned by the migration
-- owner are unaffected, because they evaluate it in the owner's context.
revoke execute on function private.is_platform_admin() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Rewrite every remaining policy that contained a DEV bypass branch.
--    Each block is skipped when its table does not exist in the target schema.
--    <old form>  (( SELECT private.is_platform_admin()) OR <tenant control>)
--    <new form>  (<tenant control>)
--    Removing a constant-false OR operand preserves the tenant semantics
--    exactly; it cannot widen access, and no other policy is touched.
-- ---------------------------------------------------------------------------
-- --------------------------------------------------------------------------
-- public.academic_cycles (3 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.academic_cycles') is null then
    return;
  end if;

  drop policy if exists "school academic catalog read insert" on public.academic_cycles;
  create policy "school academic catalog read insert"
  on public.academic_cycles
  for insert to "authenticated"
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

  drop policy if exists "school academic catalog read select" on public.academic_cycles;
  create policy "school academic catalog read select"
  on public.academic_cycles
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'accountant'::text, 'teacher'::text]))
  )
;

  drop policy if exists "school academic catalog read update" on public.academic_cycles;
  create policy "school academic catalog read update"
  on public.academic_cycles
  for update to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'accountant'::text, 'teacher'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.academic_levels (3 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.academic_levels') is null then
    return;
  end if;

  drop policy if exists "school academic levels read insert" on public.academic_levels;
  create policy "school academic levels read insert"
  on public.academic_levels
  for insert to "authenticated"
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

  drop policy if exists "school academic levels read select" on public.academic_levels;
  create policy "school academic levels read select"
  on public.academic_levels
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'accountant'::text, 'teacher'::text]))
  )
;

  drop policy if exists "school academic levels read update" on public.academic_levels;
  create policy "school academic levels read update"
  on public.academic_levels
  for update to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'accountant'::text, 'teacher'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.academic_periods (3 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.academic_periods') is null then
    return;
  end if;

  drop policy if exists "school academic periods read insert" on public.academic_periods;
  create policy "school academic periods read insert"
  on public.academic_periods
  for insert to "authenticated"
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

  drop policy if exists "school academic periods read select" on public.academic_periods;
  create policy "school academic periods read select"
  on public.academic_periods
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'accountant'::text, 'teacher'::text]))
  )
;

  drop policy if exists "school academic periods read update" on public.academic_periods;
  create policy "school academic periods read update"
  on public.academic_periods
  for update to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'accountant'::text, 'teacher'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.admission_programs (2 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.admission_programs') is null then
    return;
  end if;

  drop policy if exists "school admins manage admission programs" on public.admission_programs;
  create policy "school admins manage admission programs"
  on public.admission_programs
  for all to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text]))
  )
;

  drop policy if exists "school staff read admission programs" on public.admission_programs;
  create policy "school staff read admission programs"
  on public.admission_programs
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'admissions'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.application_documents (8 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.application_documents') is null then
    return;
  end if;

  drop policy if exists "admissions staff delete application documents" on public.application_documents;
  create policy "admissions staff delete application documents"
  on public.application_documents
  for delete to "authenticated"
  using (
    (application_id IN ( SELECT applications.id
   FROM applications
  WHERE (applications.school_id = ( SELECT private.current_school_id() AS current_school_id)))) AND ( SELECT private.has_school_capability('admissions_write'::text) AS has_school_capability)
  )
;

  drop policy if exists "admissions staff insert application documents" on public.application_documents;
  create policy "admissions staff insert application documents"
  on public.application_documents
  for insert to "authenticated"
  with check (
    (application_id IN ( SELECT applications.id
   FROM applications
  WHERE (applications.school_id = ( SELECT private.current_school_id() AS current_school_id)))) AND ( SELECT private.has_school_capability('admissions_write'::text) AS has_school_capability)
  )
;

  drop policy if exists "admissions staff read application documents" on public.application_documents;
  create policy "admissions staff read application documents"
  on public.application_documents
  for select to "authenticated"
  using (
    (application_id IN ( SELECT applications.id
   FROM applications
  WHERE (applications.school_id = ( SELECT private.current_school_id() AS current_school_id)))) AND ( SELECT private.has_school_capability('admissions_read'::text) AS has_school_capability)
  )
;

  drop policy if exists "admissions staff update application documents" on public.application_documents;
  create policy "admissions staff update application documents"
  on public.application_documents
  for update to "authenticated"
  using (
    (application_id IN ( SELECT applications.id
   FROM applications
  WHERE (applications.school_id = ( SELECT private.current_school_id() AS current_school_id)))) AND ( SELECT private.has_school_capability('admissions_write'::text) AS has_school_capability)
  )
  with check (
    (application_id IN ( SELECT applications.id
   FROM applications
  WHERE (applications.school_id = ( SELECT private.current_school_id() AS current_school_id)))) AND ( SELECT private.has_school_capability('admissions_write'::text) AS has_school_capability)
  )
;

  drop policy if exists "school admins delete application documents" on public.application_documents;
  create policy "school admins delete application documents"
  on public.application_documents
  for delete to "authenticated"
  using (
    (application_id IN ( SELECT applications.id
   FROM applications
  WHERE (applications.school_id = ( SELECT private.current_school_id() AS current_school_id)))) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text]))
  )
;

  drop policy if exists "school admins insert application documents" on public.application_documents;
  create policy "school admins insert application documents"
  on public.application_documents
  for insert to "authenticated"
  with check (
    (application_id IN ( SELECT applications.id
   FROM applications
  WHERE (applications.school_id = ( SELECT private.current_school_id() AS current_school_id)))) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text]))
  )
;

  drop policy if exists "school admins update application documents" on public.application_documents;
  create policy "school admins update application documents"
  on public.application_documents
  for update to "authenticated"
  using (
    (application_id IN ( SELECT applications.id
   FROM applications
  WHERE (applications.school_id = ( SELECT private.current_school_id() AS current_school_id)))) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text]))
  )
  with check (
    (application_id IN ( SELECT applications.id
   FROM applications
  WHERE (applications.school_id = ( SELECT private.current_school_id() AS current_school_id)))) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text]))
  )
;

  drop policy if exists "scolarite read accepted application documents" on public.application_documents;
  create policy "scolarite read accepted application documents"
  on public.application_documents
  for select to "authenticated"
  using (
    (application_id IN ( SELECT applications.id
   FROM applications
  WHERE ((applications.school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (applications.status = ANY (ARRAY['accepted'::text, 'converted'::text]))))) AND ( SELECT private.has_school_capability('academic_read'::text) AS has_school_capability)
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.application_events (2 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.application_events') is null then
    return;
  end if;

  drop policy if exists "admissions staff read application events" on public.application_events;
  create policy "admissions staff read application events"
  on public.application_events
  for select to "authenticated"
  using (
    (application_id IN ( SELECT applications.id
   FROM applications
  WHERE (applications.school_id = ( SELECT private.current_school_id() AS current_school_id)))) AND ( SELECT private.has_school_capability('admissions_read'::text) AS has_school_capability)
  )
;

  drop policy if exists "scolarite read accepted application events" on public.application_events;
  create policy "scolarite read accepted application events"
  on public.application_events
  for select to "authenticated"
  using (
    (application_id IN ( SELECT applications.id
   FROM applications
  WHERE ((applications.school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (applications.status = ANY (ARRAY['accepted'::text, 'converted'::text]))))) AND ( SELECT private.has_school_capability('academic_read'::text) AS has_school_capability)
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.applications (4 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.applications') is null then
    return;
  end if;

  drop policy if exists "admissions staff read applications" on public.applications;
  create policy "admissions staff read applications"
  on public.applications
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND ( SELECT private.has_school_capability('admissions_read'::text) AS has_school_capability)
  )
;

  drop policy if exists "admissions staff update applications" on public.applications;
  create policy "admissions staff update applications"
  on public.applications
  for update to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND ( SELECT private.has_school_capability('admissions_write'::text) AS has_school_capability)
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND ( SELECT private.has_school_capability('admissions_write'::text) AS has_school_capability)
  )
;

  -- the whole predicate was the platform bypass: no tenant control survives.
  drop policy if exists "platform admins manage applications" on public.applications;

  drop policy if exists "scolarite read accepted applications" on public.applications;
  create policy "scolarite read accepted applications"
  on public.applications
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (status = ANY (ARRAY['accepted'::text, 'converted'::text])) AND ( SELECT private.has_school_capability('academic_read'::text) AS has_school_capability)
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.assessment_components (3 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.assessment_components') is null then
    return;
  end if;

  drop policy if exists "school assessment components read insert" on public.assessment_components;
  create policy "school assessment components read insert"
  on public.assessment_components
  for insert to "authenticated"
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

  drop policy if exists "school assessment components read select" on public.assessment_components;
  create policy "school assessment components read select"
  on public.assessment_components
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'teacher'::text]))
  )
;

  drop policy if exists "school assessment components read update" on public.assessment_components;
  create policy "school assessment components read update"
  on public.assessment_components
  for update to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'teacher'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.attendance (4 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.attendance') is null then
    return;
  end if;

  drop policy if exists "school leadership delete attendance" on public.attendance;
  create policy "school leadership delete attendance"
  on public.attendance
  for delete to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text]))
  )
;

  drop policy if exists "school leadership update attendance" on public.attendance;
  create policy "school leadership update attendance"
  on public.attendance
  for update to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text])) AND (EXISTS ( SELECT 1
   FROM (students s
     JOIN courses c ON (((c.school_id = attendance.school_id) AND (c.classe_id = s.classe_id))))
  WHERE ((s.id = attendance.student_id) AND (s.school_id = attendance.school_id) AND (s.is_demo IS FALSE) AND (c.id = attendance.course_id) AND (c.is_demo IS FALSE))))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text])) AND (EXISTS ( SELECT 1
   FROM (students s
     JOIN courses c ON (((c.school_id = attendance.school_id) AND (c.classe_id = s.classe_id))))
  WHERE ((s.id = attendance.student_id) AND (s.school_id = attendance.school_id) AND (s.is_demo IS FALSE) AND (c.id = attendance.course_id) AND (c.is_demo IS FALSE))))
  )
;

  drop policy if exists "school roles read attendance" on public.attendance;
  create policy "school roles read attendance"
  on public.attendance
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (EXISTS ( SELECT 1
   FROM students s
  WHERE ((s.id = attendance.student_id) AND (s.school_id = attendance.school_id) AND (s.is_demo IS FALSE)))) AND (EXISTS ( SELECT 1
   FROM (courses c
     JOIN students s ON (((s.id = attendance.student_id) AND (s.school_id = attendance.school_id) AND (s.classe_id = c.classe_id))))
  WHERE ((c.id = attendance.course_id) AND (c.school_id = attendance.school_id) AND (c.is_demo IS FALSE) AND ((( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text])) OR ((( SELECT private.current_school_role() AS current_school_role) = 'teacher'::text) AND (c.teacher_id = ( SELECT private.current_teacher_id() AS current_teacher_id)))))))
  )
;

  drop policy if exists "school staff insert attendance" on public.attendance;
  create policy "school staff insert attendance"
  on public.attendance
  for insert to "authenticated"
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (EXISTS ( SELECT 1
   FROM students s
  WHERE ((s.id = attendance.student_id) AND (s.school_id = attendance.school_id) AND (s.is_demo IS FALSE)))) AND (EXISTS ( SELECT 1
   FROM (courses c
     JOIN students s ON (((s.id = attendance.student_id) AND (s.school_id = attendance.school_id) AND (s.classe_id = c.classe_id))))
  WHERE ((c.id = attendance.course_id) AND (c.school_id = attendance.school_id) AND (c.is_demo IS FALSE) AND ((( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text])) OR ((( SELECT private.current_school_role() AS current_school_role) = 'teacher'::text) AND (c.teacher_id = ( SELECT private.current_teacher_id() AS current_teacher_id)))))))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.audit_logs (1 policy(ies))
--
-- Guarded per policy, not per table: the finance migration applied later in
-- the chain rewrites payments/expenses to their accountant-only form, which
-- carries no bypass branch. That form must be preserved, so each policy is
-- only rewritten while it still contains the bypass.
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.audit_logs') is null then
    return;
  end if;

  if exists (
    select 1 from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'audit_logs'
      and p.polname = 'school leadership read audit'
      and (pg_get_expr(p.polqual, p.polrelid) ilike '%is_platform_admin%'
        or coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ilike '%is_platform_admin%')
  ) then
    drop policy if exists "school leadership read audit" on public.audit_logs;
    create policy "school leadership read audit"
    on public.audit_logs
    for select to "authenticated"
    using (
      (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text]))
    )
    ;
  end if;

end $$;

-- --------------------------------------------------------------------------
-- public.classes (2 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.classes') is null then
    return;
  end if;

  drop policy if exists "school roles read classes" on public.classes;
  create policy "school roles read classes"
  on public.classes
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND ((( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text])) OR ((( SELECT private.current_school_role() AS current_school_role) = 'teacher'::text) AND (EXISTS ( SELECT 1
   FROM courses c
  WHERE ((c.school_id = classes.school_id) AND (c.classe_id = classes.id) AND (c.teacher_id = ( SELECT private.current_teacher_id() AS current_teacher_id)) AND (c.is_demo IS FALSE) AND (c.archived_at IS NULL))))))
  )
;

  drop policy if exists "school staff manage classes" on public.classes;
  create policy "school staff manage classes"
  on public.classes
  for all to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.courses (2 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.courses') is null then
    return;
  end if;

  drop policy if exists "school roles read courses" on public.courses;
  create policy "school roles read courses"
  on public.courses
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND ((( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text])) OR ((( SELECT private.current_school_role() AS current_school_role) = 'teacher'::text) AND (teacher_id = ( SELECT private.current_teacher_id() AS current_teacher_id))))
  )
;

  drop policy if exists "school staff manage courses" on public.courses;
  create policy "school staff manage courses"
  on public.courses
  for all to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.expenses (2 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.expenses') is null then
    return;
  end if;

  if exists (
    select 1 from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'expenses'
      and p.polname = 'finance roles manage expenses'
      and (pg_get_expr(p.polqual, p.polrelid) ilike '%is_platform_admin%'
        or coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ilike '%is_platform_admin%')
  ) then
    drop policy if exists "finance roles manage expenses" on public.expenses;
    create policy "finance roles manage expenses"
    on public.expenses
    for all to "authenticated"
    using (
      (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'accountant'::text]))
    )
    with check (
      (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'accountant'::text]))
    )
    ;
  end if;

  if exists (
    select 1 from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'expenses'
      and p.polname = 'finance roles read expenses'
      and (pg_get_expr(p.polqual, p.polrelid) ilike '%is_platform_admin%'
        or coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ilike '%is_platform_admin%')
  ) then
    drop policy if exists "finance roles read expenses" on public.expenses;
    create policy "finance roles read expenses"
    on public.expenses
    for select to "authenticated"
    using (
      (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'accountant'::text]))
    )
    ;
  end if;

end $$;

-- --------------------------------------------------------------------------
-- public.fees (2 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.fees') is null then
    return;
  end if;

  drop policy if exists "finance roles read fees" on public.fees;
  create policy "finance roles read fees"
  on public.fees
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'accountant'::text, 'registrar'::text]))
  )
;

  drop policy if exists "school staff manage fees" on public.fees;
  create policy "school staff manage fees"
  on public.fees
  for all to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.payments (2 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.payments') is null then
    return;
  end if;

  if exists (
    select 1 from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'payments'
      and p.polname = 'finance roles manage payments'
      and (pg_get_expr(p.polqual, p.polrelid) ilike '%is_platform_admin%'
        or coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ilike '%is_platform_admin%')
  ) then
    drop policy if exists "finance roles manage payments" on public.payments;
    create policy "finance roles manage payments"
    on public.payments
    for all to "authenticated"
    using (
      (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'accountant'::text]))
    )
    with check (
      (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'accountant'::text]))
    )
    ;
  end if;

  if exists (
    select 1 from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'payments'
      and p.polname = 'finance roles read payments'
      and (pg_get_expr(p.polqual, p.polrelid) ilike '%is_platform_admin%'
        or coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ilike '%is_platform_admin%')
  ) then
    drop policy if exists "finance roles read payments" on public.payments;
    create policy "finance roles read payments"
    on public.payments
    for select to "authenticated"
    using (
      (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'accountant'::text]))
    )
    ;
  end if;

end $$;

-- --------------------------------------------------------------------------
-- public.school_memberships (1 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.school_memberships') is null then
    return;
  end if;

  drop policy if exists "users can read their own membership" on public.school_memberships;
  create policy "users can read their own membership"
  on public.school_memberships
  for select to "authenticated"
  using (
    user_id = ( SELECT auth.uid() AS uid)
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.schools (1 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.schools') is null then
    return;
  end if;

  drop policy if exists "school members can read their school" on public.schools;
  create policy "school members can read their school"
  on public.schools
  for select to "authenticated"
  using (
    id = ( SELECT private.current_school_id() AS current_school_id)
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.student_academic_paths (3 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.student_academic_paths') is null then
    return;
  end if;

  drop policy if exists "school academic paths read insert" on public.student_academic_paths;
  create policy "school academic paths read insert"
  on public.student_academic_paths
  for insert to "authenticated"
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

  drop policy if exists "school academic paths read select" on public.student_academic_paths;
  create policy "school academic paths read select"
  on public.student_academic_paths
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'teacher'::text]))
  )
;

  drop policy if exists "school academic paths read update" on public.student_academic_paths;
  create policy "school academic paths read update"
  on public.student_academic_paths
  for update to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'teacher'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.student_assessment_grades (3 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.student_assessment_grades') is null then
    return;
  end if;

  drop policy if exists "school assessment grades read insert" on public.student_assessment_grades;
  create policy "school assessment grades read insert"
  on public.student_assessment_grades
  for insert to "authenticated"
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'teacher'::text]))
  )
;

  drop policy if exists "school assessment grades read select" on public.student_assessment_grades;
  create policy "school assessment grades read select"
  on public.student_assessment_grades
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'teacher'::text]))
  )
;

  drop policy if exists "school assessment grades read update" on public.student_assessment_grades;
  create policy "school assessment grades read update"
  on public.student_assessment_grades
  for update to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'teacher'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'teacher'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.student_group_memberships (3 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.student_group_memberships') is null then
    return;
  end if;

  drop policy if exists "school student group memberships read insert" on public.student_group_memberships;
  create policy "school student group memberships read insert"
  on public.student_group_memberships
  for insert to "authenticated"
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

  drop policy if exists "school student group memberships read select" on public.student_group_memberships;
  create policy "school student group memberships read select"
  on public.student_group_memberships
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'teacher'::text]))
  )
;

  drop policy if exists "school student group memberships read update" on public.student_group_memberships;
  create policy "school student group memberships read update"
  on public.student_group_memberships
  for update to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'teacher'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.student_groups (3 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.student_groups') is null then
    return;
  end if;

  drop policy if exists "school student groups read insert" on public.student_groups;
  create policy "school student groups read insert"
  on public.student_groups
  for insert to "authenticated"
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

  drop policy if exists "school student groups read select" on public.student_groups;
  create policy "school student groups read select"
  on public.student_groups
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'accountant'::text, 'teacher'::text]))
  )
;

  drop policy if exists "school student groups read update" on public.student_groups;
  create policy "school student groups read update"
  on public.student_groups
  for update to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'accountant'::text, 'teacher'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.student_matricule_assignments (1 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.student_matricule_assignments') is null then
    return;
  end if;

  drop policy if exists "school matricule history read" on public.student_matricule_assignments;
  create policy "school matricule history read"
  on public.student_matricule_assignments
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.student_progressions (3 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.student_progressions') is null then
    return;
  end if;

  drop policy if exists "school progressions read insert" on public.student_progressions;
  create policy "school progressions read insert"
  on public.student_progressions
  for insert to "authenticated"
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

  drop policy if exists "school progressions read select" on public.student_progressions;
  create policy "school progressions read select"
  on public.student_progressions
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'teacher'::text]))
  )
;

  drop policy if exists "school progressions read update" on public.student_progressions;
  create policy "school progressions read update"
  on public.student_progressions
  for update to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'teacher'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.student_qr_scan_log (1 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.student_qr_scan_log') is null then
    return;
  end if;

  drop policy if exists "school qr scan log read" on public.student_qr_scan_log;
  create policy "school qr scan log read"
  on public.student_qr_scan_log
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.student_result_changes (1 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.student_result_changes') is null then
    return;
  end if;

  drop policy if exists "school student result changes read" on public.student_result_changes;
  create policy "school student result changes read"
  on public.student_result_changes
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.student_results (3 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.student_results') is null then
    return;
  end if;

  drop policy if exists "school student results read insert" on public.student_results;
  create policy "school student results read insert"
  on public.student_results
  for insert to "authenticated"
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

  drop policy if exists "school student results read select" on public.student_results;
  create policy "school student results read select"
  on public.student_results
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND ((( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'teacher'::text])) OR ((( SELECT private.current_school_role() AS current_school_role) = 'accountant'::text) AND (status = 'published'::text)))
  )
;

  drop policy if exists "school student results read update" on public.student_results;
  create policy "school student results read update"
  on public.student_results
  for update to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND ((( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'teacher'::text])) OR ((( SELECT private.current_school_role() AS current_school_role) = 'accountant'::text) AND (status = 'published'::text)))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.students (2 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.students') is null then
    return;
  end if;

  drop policy if exists "school staff manage students" on public.students;
  create policy "school staff manage students"
  on public.students
  for all to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

  drop policy if exists "school staff read students" on public.students;
  create policy "school staff read students"
  on public.students
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND ((( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text])) OR ((( SELECT private.current_school_role() AS current_school_role) = 'teacher'::text) AND (EXISTS ( SELECT 1
   FROM courses c
  WHERE ((c.school_id = students.school_id) AND (c.classe_id = students.classe_id) AND (c.teacher_id = ( SELECT private.current_teacher_id() AS current_teacher_id)) AND (c.is_demo IS FALSE) AND (c.archived_at IS NULL))))))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.teacher_activities (2 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.teacher_activities') is null then
    return;
  end if;

  drop policy if exists "teacher activity insert scoped" on public.teacher_activities;
  create policy "teacher activity insert scoped"
  on public.teacher_activities
  for insert to "authenticated"
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND ((( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text])) OR ((( SELECT private.current_school_role() AS current_school_role) = 'teacher'::text) AND (teacher_id = ( SELECT private.current_teacher_id() AS current_teacher_id)) AND (classe_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM courses c
  WHERE ((c.school_id = teacher_activities.school_id) AND (c.classe_id = teacher_activities.classe_id) AND (c.teacher_id = teacher_activities.teacher_id) AND (c.is_demo IS FALSE) AND (c.archived_at IS NULL))))))
  )
;

  drop policy if exists "teacher activity read scoped" on public.teacher_activities;
  create policy "teacher activity read scoped"
  on public.teacher_activities
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND ((( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text])) OR ((( SELECT private.current_school_role() AS current_school_role) = 'teacher'::text) AND (teacher_id = ( SELECT private.current_teacher_id() AS current_teacher_id)) AND (classe_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM courses c
  WHERE ((c.school_id = teacher_activities.school_id) AND (c.classe_id = teacher_activities.classe_id) AND (c.teacher_id = teacher_activities.teacher_id) AND (c.is_demo IS FALSE) AND (c.archived_at IS NULL))))))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.teacher_payrolls (2 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.teacher_payrolls') is null then
    return;
  end if;

  drop policy if exists "payroll insert scoped" on public.teacher_payrolls;
  create policy "payroll insert scoped"
  on public.teacher_payrolls
  for insert to "authenticated"
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'accountant'::text]))
  )
;

  drop policy if exists "payroll read scoped" on public.teacher_payrolls;
  create policy "payroll read scoped"
  on public.teacher_payrolls
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND ((( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'accountant'::text])) OR ((teacher_id = ( SELECT private.current_teacher_id() AS current_teacher_id)) AND (( SELECT private.current_school_role() AS current_school_role) = 'teacher'::text)))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.teachers (2 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.teachers') is null then
    return;
  end if;

  drop policy if exists "school leadership manage teachers" on public.teachers;
  create policy "school leadership manage teachers"
  on public.teachers
  for all to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text]))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text]))
  )
;

  drop policy if exists "school staff read teachers" on public.teachers;
  create policy "school staff read teachers"
  on public.teachers
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (is_demo IS FALSE) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'accountant'::text]))
  )
;

end $$;

-- --------------------------------------------------------------------------
-- public.teaching_assignments (3 policy(ies))
-- --------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.teaching_assignments') is null then
    return;
  end if;

  drop policy if exists "school teaching assignments read insert" on public.teaching_assignments;
  create policy "school teaching assignments read insert"
  on public.teaching_assignments
  for insert to "authenticated"
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

  drop policy if exists "school teaching assignments read select" on public.teaching_assignments;
  create policy "school teaching assignments read select"
  on public.teaching_assignments
  for select to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND ((( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'accountant'::text])) OR ((( SELECT private.current_school_role() AS current_school_role) = 'teacher'::text) AND (teacher_id = ( SELECT private.current_teacher_id() AS current_teacher_id))))
  )
;

  drop policy if exists "school teaching assignments read update" on public.teaching_assignments;
  create policy "school teaching assignments read update"
  on public.teaching_assignments
  for update to "authenticated"
  using (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND ((( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text, 'accountant'::text])) OR ((( SELECT private.current_school_role() AS current_school_role) = 'teacher'::text) AND (teacher_id = ( SELECT private.current_teacher_id() AS current_teacher_id))))
  )
  with check (
    (school_id = ( SELECT private.current_school_id() AS current_school_id)) AND (( SELECT private.current_school_role() AS current_school_role) = ANY (ARRAY['director'::text, 'admin'::text, 'registrar'::text]))
  )
;

end $$;

-- ---------------------------------------------------------------------------
-- 3. Safety net for policies this repository does not name explicitly.
--    A policy whose expression still calls the platform bypass is rewritten by
--    removing its leading OR operand. If the shape is unexpected the
--    transaction aborts, so a bypass can never silently survive deployment.
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
  v_qual text;
  v_check text;
  v_prefix text := '(( SELECT private.is_platform_admin() AS is_platform_admin) OR ';
  v_roles text;
begin
  for r in
    select n.nspname as schemaname,
           c.relname  as tablename,
           p.polname  as policyname,
           p.polcmd::text as cmd,
           pg_get_expr(p.polqual, p.polrelid) as qual,
           coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as check_expr,
           (select string_agg(format('%I', a.rolname), ', ')
              from pg_roles a
             where a.oid = any(p.polroles)) as roles
      from pg_policy p
      join pg_class c on c.oid = p.polrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('public', 'storage')
       and (pg_get_expr(p.polqual, p.polrelid) like '%is_platform_admin%'
            or coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') like '%is_platform_admin%')
  loop
    v_qual := r.qual;
    v_check := r.check_expr;

    if v_qual like v_prefix || '%' then
      v_qual := substring(v_qual from length(v_prefix) + 1);
      v_qual := left(v_qual, length(v_qual) - 1);
    elsif v_qual <> '' then
      raise exception 'tenant_isolation: unexpected bypass shape in %.% policy "%" USING %',
        r.schemaname, r.tablename, r.policyname, v_qual;
    end if;

    if v_check like v_prefix || '%' then
      v_check := substring(v_check from length(v_prefix) + 1);
      v_check := left(v_check, length(v_check) - 1);
    elsif v_check <> '' then
      raise exception 'tenant_isolation: unexpected bypass shape in %.% policy "%" WITH CHECK %',
        r.schemaname, r.tablename, r.policyname, v_check;
    end if;

    v_roles := coalesce(nullif(r.roles, ''), 'public');

    execute format('drop policy if exists %I on %I.%I',
      r.policyname, r.schemaname, r.tablename);

    execute format(
      'create policy %I on %I.%I for %s to %s%s%s',
      r.policyname, r.schemaname, r.tablename,
      -- pg_policy.polcmd is a one-character code: * r a w d.
      case r.cmd
        when '*' then 'all'
        when 'r' then 'select'
        when 'a' then 'insert'
        when 'w' then 'update'
        when 'd' then 'delete'
        else 'all'
      end,
      v_roles,
      case when v_qual  <> '' then format(' using (%s)', v_qual)  else '' end,
      case when v_check <> '' then format(' with check (%s)', v_check) else '' end
    );
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Views and SECURITY DEFINER entry points must not run with owner rights.
--    public.v_school_settings_resolved was owned by the migration owner and
--    granted SELECT to authenticated, so it read every tenant's settings.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.v_school_settings_resolved') is not null then
    execute $ddl$
      create or replace view public.v_school_settings_resolved
      with (security_invoker = true)
      as
      select s.id as school_id,
             s.name as school_name,
             s.slug,
             coalesce(ss.timezone, 'Africa/Conakry') as timezone,
             coalesce(ss.locale, 'fr-FR') as locale,
             coalesce(ss.currency_code, 'GNF') as currency_code,
             coalesce(ss.currency_symbol, 'FG') as currency_symbol,
             coalesce(ss.currency_decimals::integer, 0) as currency_decimals,
             coalesce(ss.date_format, 'DD/MM/YYYY') as date_format,
             coalesce(ss.time_format, 'HH:mm') as time_format,
             coalesce(ss.datetime_format, 'DD/MM/YYYY HH:mm') as datetime_format,
             coalesce(ss.number_format, 'fr-FR') as number_format,
             coalesce(ss.week_start::integer, 1) as week_start
        from public.schools s
        join public.school_settings ss on ss.school_id = s.id
       where s.id = (select private.current_school_id())
    $ddl$;

    execute $ddl$
      revoke all on public.v_school_settings_resolved from public, anon;
      grant select on public.v_school_settings_resolved to authenticated;
      grant all on public.v_school_settings_resolved to service_role;
    $ddl$;
  end if;

  -- get_current_school_settings() was callable by PUBLIC: an unauthenticated
  -- caller reached a SECURITY DEFINER entry point. Restrict it to callers that
  -- have an authenticated session.
  if to_regprocedure('public.get_current_school_settings()') is not null then
    execute $ddl$
      revoke execute on function public.get_current_school_settings() from public, anon;
      grant execute on function public.get_current_school_settings() to authenticated, service_role;
    $ddl$;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5. public.student_credit_usages allowed an INSERT against any credit: its
--    WITH CHECK was literally `true`, so a caller could attach a usage to
--    another tenant's credit.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.student_credit_usages') is null then
    return;
  end if;

  drop policy if exists "finance roles manage credit usages" on public.student_credit_usages;
  create policy "finance roles manage credit usages" on public.student_credit_usages
  for all to authenticated
  using (
    exists (
      select 1 from public.student_credits c
      where c.id = student_credit_usages.credit_id
        and c.school_id = (select private.current_school_id())
        and (select private.current_school_role()) in ('director', 'admin', 'accountant')
    )
  )
  with check (
    exists (
      select 1 from public.student_credits c
      where c.id = student_credit_usages.credit_id
        and c.school_id = (select private.current_school_id())
        and (select private.current_school_role()) in ('director', 'admin', 'accountant')
    )
  );
end $$;

-- ---------------------------------------------------------------------------
-- 6. Verification: nothing in public/storage may still reference the platform
--    bypass. This is the guard the CI job runs before any deployment.
-- ---------------------------------------------------------------------------
do $$
declare
  leftover record;
begin
  for leftover in
    select n.nspname || '.' || c.relname || ' policy "' || p.polname || '"' as target
      from pg_policy p
      join pg_class c on c.oid = p.polrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('public', 'storage')
       and (pg_get_expr(p.polqual, p.polrelid) like '%is_platform_admin%'
            or coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') like '%is_platform_admin%')
  loop
    raise exception
      'tenant_isolation_regression: % still references private.is_platform_admin()',
      leftover.target;
  end loop;

  if private.is_platform_admin() is distinct from false then
    raise exception 'tenant_isolation_regression: private.is_platform_admin() must stay false';
  end if;

  if pg_get_functiondef('private.is_platform_admin()'::regprocedure) not like '%select false%' then
    raise exception 'tenant_isolation_regression: is_platform_admin() body is not the disabled form';
  end if;
end $$;

commit;
