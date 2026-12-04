-- UNIVIA — RLS hardening for LMD and Admissions tables.
-- This migration removes all private.is_platform_admin() references from policies
-- to prevent platform DEV bypass after migration #309 is applied.
--
-- IMPORTANT : This migration MUST be applied AFTER 20261130011800_block_platform_dev_tenant_rls_bypass.sql
-- (Issue #309) and 20261210000000_finance_accountant_only_rls.sql.
--
-- If Production has not yet applied #309, these policies will still allow DEV bypass.
-- Review with maintainer before applying to Production.

begin;

-- ============================================================================
-- LMD STRUCTURE TABLES: Policies without DEV bypass
-- These tables are read-heavy; directors/admins need full access for configuration.
-- ============================================================================

-- academic_years
drop policy if exists "school roles read academic_years" on public.academic_years;
create policy "school roles read academic_years" on public.academic_years
for all to authenticated using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar','accountant')
) with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
);

-- semesters
drop policy if exists "school roles read semesters" on public.semesters;
create policy "school roles read semesters" on public.semesters
for all to authenticated using (
  academic_year_id in (
    select id from public.academic_years 
    where school_id = (select private.current_school_id())
  )
  and (select private.current_school_role()) in ('director','admin','registrar','accountant')
) with check (
  academic_year_id in (
    select id from public.academic_years 
    where school_id = (select private.current_school_id())
  )
  and (select private.current_school_role()) in ('director','admin','registrar')
);

-- faculties
drop policy if exists "school roles read faculties" on public.faculties;
create policy "school roles read faculties" on public.faculties
for all to authenticated using (
  school_id = (select private.current_school_id())
  and is_active is true
  and (select private.current_school_role()) in ('director','admin','registrar','accountant')
) with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
);

-- departments
drop policy if exists "school roles read departments" on public.departments;
create policy "school roles read departments" on public.departments
for all to authenticated using (
  department_id in (
    select id from public.faculties 
    where school_id = (select private.current_school_id())
  )
  and (select private.current_school_role()) in ('director','admin','registrar','accountant')
) with check (
  department_id in (
    select id from public.faculties 
    where school_id = (select private.current_school_id())
  )
  and (select private.current_school_role()) in ('director','admin')
);

-- programs
drop policy if exists "school roles read programs" on public.programs;
create policy "school roles read programs" on public.programs
for all to authenticated using (
  school_id = (select private.current_school_id())
  and is_active is true
  and (select private.current_school_role()) in ('director','admin','registrar','accountant')
) with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
);

-- lmd_levels
drop policy if exists "school roles read lmd_levels" on public.lmd_levels;
create policy "school roles read lmd_levels" on public.lmd_levels
for all to authenticated using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
) with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
);

-- curriculum_versions
drop policy if exists "school roles read curriculum_versions" on public.curriculum_versions;
create policy "school roles read curriculum_versions" on public.curriculum_versions
for all to authenticated using (
  program_id in (select id from public.programs where school_id = (select private.current_school_id()))
  and (select private.current_school_role()) in ('director','admin','registrar')
) with check (
  program_id in (select id from public.programs where school_id = (select private.current_school_id()))
  and (select private.current_school_role()) in ('director','admin')
);

-- ues
drop policy if exists "school roles read ues" on public.ues;
create policy "school roles read ues" on public.ues
for all to authenticated using (
  curriculum_version_id in (select id from public.curriculum_versions where program_id in (select id from public.programs where school_id = (select private.current_school_id())))
  and (select private.current_school_role()) in ('director','admin','registrar','teacher')
) with check (
  curriculum_version_id in (select id from public.curriculum_versions where program_id in (select id from public.programs where school_id = (select private.current_school_id())))
  and (select private.current_school_role()) in ('director','admin','registrar')
);

-- ec
drop policy if exists "school roles read ecs" on public.ecs;
create policy "school roles read ecs" on public.ecs
for all to authenticated using (
  ue_id in (select id from public.ues where curriculum_version_id in (select id from public.curriculum_versions where program_id in (select id from public.programs where school_id = (select private.current_school_id()))))
  and (select private.current_school_role()) in ('director','admin','registrar','teacher')
) with check (
  ue_id in (select id from public.ues where curriculum_version_id in (select id from public.curriculum_versions where program_id in (select id from public.programs where school_id = (select private.current_school_id()))))
  and (select private.current_school_role()) in ('director','admin','registrar')
);

-- administrative_enrollments
drop policy if exists "school roles read admin_enrollments" on public.administrative_enrollments;
create policy "school roles read admin_enrollments" on public.administrative_enrollments
for all to authenticated using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar','accountant')
) with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
);

-- pedagogical_enrollments
drop policy if exists "school roles read ped_enrollments" on public.pedagogical_enrollments;
create policy "school roles read ped_enrollments" on public.pedagogical_enrollments
for all to authenticated using (
  administrative_enrollment_id in (select id from public.administrative_enrollments where school_id = (select private.current_school_id()))
  and (select private.current_school_role()) in ('director','admin','registrar','teacher')
) with check (
  administrative_enrollment_id in (select id from public.administrative_enrollments where school_id = (select private.current_school_id()))
  and (select private.current_school_role()) in ('director','admin','registrar')
);

-- academic_rules
drop policy if exists "school roles read academic_rules" on public.academic_rules;
create policy "school roles read academic_rules" on public.academic_rules
for all to authenticated using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
) with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin')
);

-- ============================================================================
-- ADMISSIONS TABLES: Policies without DEV bypass
-- Candidates manage their own data; school staff manage school admissions.
-- ============================================================================

-- admission_programs (READ/WRITE by school staff, READ (published) by anyone)
drop policy if exists "school staff manage admission programs" on public.admission_programs;
create policy "school staff manage admission programs" on public.admission_programs
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
);

-- applications (candidates read/create their own; school staff manage by school)
drop policy if exists "candidates read own applications" on public.applications;
create policy "candidates read own applications" on public.applications
for select to authenticated
using (candidate_id = (select auth.uid()));

drop policy if exists "candidates create own applications" on public.applications;
create policy "candidates create own applications" on public.applications
for insert to authenticated
with check (candidate_id = (select auth.uid()));

drop policy if exists "candidates update own draft applications" on public.applications;
create policy "candidates update own draft applications" on public.applications
for update to authenticated
using (candidate_id = (select auth.uid()) and status = 'draft')
with check (candidate_id = (select auth.uid()) and status = 'draft');

drop policy if exists "school staff read applications" on public.applications;
create policy "school staff read applications" on public.applications
for select to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
);

drop policy if exists "school staff manage applications" on public.applications;
create policy "school staff manage applications" on public.applications
for all to authenticated
using (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
)
with check (
  school_id = (select private.current_school_id())
  and (select private.current_school_role()) in ('director','admin','registrar')
);

-- application_documents
drop policy if exists "candidates manage own application documents" on public.application_documents;
create policy "candidates manage own application documents" on public.application_documents
for all to authenticated
using (
  application_id in (
    select id from public.applications where candidate_id = (select auth.uid())
  )
)
with check (
  application_id in (
    select id from public.applications where candidate_id = (select auth.uid())
  )
);

drop policy if exists "school staff read application documents" on public.application_documents;
create policy "school staff read application documents" on public.application_documents
for select to authenticated
using (
  application_id in (
    select id from public.applications 
    where school_id = (select private.current_school_id())
  )
  and (select private.current_school_role()) in ('director','admin','registrar')
);

drop policy if exists "school staff insert application documents" on public.application_documents;
create policy "school staff insert application documents" on public.application_documents
for insert to authenticated
with check (
  application_id in (
    select id from public.applications 
    where school_id = (select private.current_school_id())
  )
  and (select private.current_school_role()) in ('director','admin','registrar')
);

drop policy if exists "school staff update application documents" on public.application_documents;
create policy "school staff update application documents" on public.application_documents
for update to authenticated
using (
  application_id in (
    select id from public.applications 
    where school_id = (select private.current_school_id())
  )
  and (select private.current_school_role()) in ('director','admin','registrar')
)
with check (
  application_id in (
    select id from public.applications 
    where school_id = (select private.current_school_id())
  )
  and (select private.current_school_role()) in ('director','admin','registrar')
);

drop policy if exists "school staff delete application documents" on public.application_documents;
create policy "school staff delete application documents" on public.application_documents
for delete to authenticated
using (
  application_id in (
    select id from public.applications 
    where school_id = (select private.current_school_id())
  )
  and (select private.current_school_role()) in ('director','admin','registrar')
);

-- application_events (audit - school staff read only)
drop policy if exists "school staff read application events" on public.application_events;
create policy "school staff read application events" on public.application_events
for select to authenticated
using (
  application_id in (
    select id from public.applications 
    where school_id = (select private.current_school_id())
  )
  and (select private.current_school_role()) in ('director','admin','registrar')
);

-- candidate_notifications (candidates read their own; system inserts)
drop policy if exists "candidates read own notifications" on public.candidate_notifications;
create policy "candidates read own notifications" on public.candidate_notifications
for select to authenticated
using (candidate_id = (select auth.uid()));

drop policy if exists "candidates mark own notifications read" on public.candidate_notifications;
create policy "candidates mark own notifications read" on public.candidate_notifications
for update to authenticated
using (candidate_id = (select auth.uid()))
with check (candidate_id = (select auth.uid()) and is_read = true);

-- system insert candidate notifications (via triggers)
drop policy if exists "system insert candidate notifications" on public.candidate_notifications;
create policy "system insert candidate notifications" on public.candidate_notifications
for insert to authenticated
with check (true);

commit;

-- ============================================================================
-- STORAGE POLICIES: Harden admission-documents bucket
-- ============================================================================

-- The bucket should already be private. Ensure policies are tight.

-- candidates upload own documents
drop policy if exists "candidates upload own admission documents" on storage.objects;
create policy "candidates upload own admission documents" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'admission-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- candidates read own documents
drop policy if exists "candidates read own admission documents" on storage.objects;
create policy "candidates read own admission documents" on storage.objects
for select to authenticated
using (
  bucket_id = 'admission-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- school staff read documents for their applications
drop policy if exists "school staff read admission documents" on storage.objects;
create policy "school staff read admission documents" on storage.objects
for select to authenticated
using (
  bucket_id = 'admission-documents'
  and (
    (storage.foldername(name))[1] in (
      select id::text from public.candidates
      where id in (
        select candidate_id from public.applications
        where school_id = (select private.current_school_id())
      )
    )
    and (select private.current_school_role()) in ('director','admin','registrar')
  )
);

-- Note: There is no school staff INSERT/UPDATE/DELETE on admission-documents
-- as documents are uploaded by candidates themselves. This matches the
-- application policy scope.

commit;