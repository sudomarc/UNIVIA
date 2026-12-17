-- UNIVIA — Rôle Agent de pointage avec affectations limitées (#458).
-- Migration additive : ne réécrit aucune migration historique.
-- Application Production uniquement après autorisation explicite,
-- sauvegarde vérifiée, plan de retour et revue humaine (#130).

begin;

-- 1. Le rôle devient attribuable dans un membership scolaire.
alter table public.school_memberships
  drop constraint if exists school_memberships_role_check;
alter table public.school_memberships
  add constraint school_memberships_role_check
  check (role in (
    'director', 'admin', 'accountant', 'registrar',
    'admissions', 'teacher', 'attendance_agent'
  ));

-- 2. Capacité attendance_scan pour l'agent (et les rôles qui scannent
--    déjà via les routes : direction, administration, scolarité).
--    Reprend la matrice de 20261211000000 en ajoutant la branche agent ;
--    aucune capacité existante n'est retirée.
create or replace function private.has_school_capability(p_capability text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case (select private.current_school_role())
    when 'director' then p_capability in (
      'school_read', 'academic_read', 'academic_write',
      'admissions_read', 'admissions_write', 'admissions_decide',
      'finance_read', 'attendance_scan'
    )
    when 'admin' then p_capability in (
      'school_read', 'academic_read', 'academic_write',
      'admissions_read', 'admissions_write', 'finance_read',
      'attendance_scan'
    )
    when 'accountant' then p_capability in (
      'school_read', 'finance_read', 'finance_write', 'student_finance_read'
    )
    when 'registrar' then p_capability in (
      'school_read', 'academic_read', 'academic_write', 'attendance_scan'
    )
    when 'admissions' then p_capability in (
      'school_read', 'admissions_read', 'admissions_write'
    )
    when 'teacher' then p_capability in (
      'school_read', 'teacher_workspace', 'attendance_scan'
    )
    when 'attendance_agent' then p_capability in (
      'school_read', 'attendance_scan'
    )
    else false
  end
$$;

revoke all on function private.has_school_capability(text) from public, anon;
grant execute on function private.has_school_capability(text) to authenticated;

-- 3. Affectations tenant-scoped : un agent, un cours, une période.
--    Ne détourne pas teacher_id. Révocation horodatée et attribuée,
--    jamais de suppression silencieuse.
create table if not exists public.attendance_agent_assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  agent_user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null,
  valid_from timestamptz,
  valid_until timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint attendance_agent_assignment_period_check
    check (valid_from is null or valid_until is null or valid_from <= valid_until),
  constraint attendance_agent_assignment_revocation_check
    check (revoked_by is null or revoked_at is not null),
  -- Le cours appartient au même établissement que l'affectation.
  constraint attendance_agent_assignment_course_fk
    foreign key (school_id, course_id)
    references public.courses (school_id, id) on delete cascade
);

create unique index if not exists attendance_agent_assignments_active_uidx
  on public.attendance_agent_assignments (school_id, agent_user_id, course_id)
  where revoked_at is null;
create index if not exists attendance_agent_assignments_agent_idx
  on public.attendance_agent_assignments (school_id, agent_user_id)
  where revoked_at is null;
create index if not exists attendance_agent_assignments_course_idx
  on public.attendance_agent_assignments (school_id, course_id);

alter table public.attendance_agent_assignments enable row level security;
revoke all on public.attendance_agent_assignments from anon, authenticated;
grant select, insert, update on public.attendance_agent_assignments to authenticated;
grant all on public.attendance_agent_assignments to service_role;

-- Direction/Administration : gestion complète dans leur établissement.
drop policy if exists "school leadership manage attendance agent assignments"
  on public.attendance_agent_assignments;
create policy "school leadership manage attendance agent assignments"
  on public.attendance_agent_assignments
  for all to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin')
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin')
  );

-- L'agent ne lit que ses propres affectations, dans son établissement.
drop policy if exists "attendance agent reads own assignments"
  on public.attendance_agent_assignments;
create policy "attendance agent reads own assignments"
  on public.attendance_agent_assignments
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and agent_user_id = (select auth.uid())
    and (select private.current_school_role()) = 'attendance_agent'
  );

commit;
