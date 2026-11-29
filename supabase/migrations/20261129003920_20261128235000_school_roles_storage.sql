-- Role-based school authorization and private tenant storage.
-- This migration is intentionally committed only; it is NOT applied to any database.

begin;

alter table public.school_memberships
  add column if not exists teacher_id uuid;

create unique index if not exists school_memberships_teacher_uidx
  on public.school_memberships (school_id, teacher_id)
  where teacher_id is not null;

alter table public.school_memberships
  drop constraint if exists school_memberships_teacher_fk;
alter table public.school_memberships
  add constraint school_memberships_teacher_fk
  foreign key (school_id, teacher_id)
  references public.teachers (school_id, id)
  on delete set null (teacher_id);

create or replace function private.current_school_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.school_memberships m
  where m.user_id = (select auth.uid())
    and m.status = 'active'
  limit 1
$$;

create or replace function private.current_teacher_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.teacher_id
  from public.school_memberships m
  where m.user_id = (select auth.uid())
    and m.status = 'active'
    and m.role = 'teacher'
  limit 1
$$;

revoke all on function private.current_school_role() from public, anon;
revoke all on function private.current_teacher_id() from public, anon;
grant execute on function private.current_school_role() to authenticated;
grant execute on function private.current_teacher_id() to authenticated;

-- Remove the permissive school-wide policies created by the foundation migration.
drop policy if exists "school scoped access classes" on public.classes;
drop policy if exists "school scoped access students" on public.students;
drop policy if exists "school scoped access courses" on public.courses;
drop policy if exists "school scoped access attendance" on public.attendance;
drop policy if exists "school scoped access fees" on public.fees;
drop policy if exists "school scoped access payments" on public.payments;
drop policy if exists "school scoped access expenses" on public.expenses;
drop policy if exists "school scoped access teachers" on public.teachers;
drop policy if exists "school scoped access teacher activities" on public.teacher_activities;
drop policy if exists "school scoped access teacher payrolls" on public.teacher_payrolls;
drop policy if exists "school scoped payroll insert" on public.teacher_payrolls;
drop policy if exists "school scoped activity summary" on public.audit_logs;

-- Classes: leadership and school-life staff may read the directory; teachers
-- see only classes represented by their assigned courses.
create policy "school roles read classes" on public.classes
for select to authenticated
using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and is_demo is false
      and (
        (select private.current_school_role()) in ('director','admin','registrar')
        or (
          (select private.current_school_role()) = 'teacher'
          and exists (
            select 1 from public.courses c
            where c.school_id = classes.school_id
              and c.classe_id = classes.id
              and c.teacher_id = (select private.current_teacher_id())
              and c.is_demo is false
              and c.archived_at is null
          )
        )
      ))
);
create policy "school staff manage classes" on public.classes
for all to authenticated
using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and is_demo is false
      and (select private.current_school_role()) in ('director','admin','registrar'))
)
with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and is_demo is false
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

-- Students: registrar and leadership have full school records. Teachers only
-- see students in classes for which they have an assigned course.
create policy "school staff read students" on public.students
for select to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
    and (
      (select private.current_school_role()) in ('director','admin','registrar')
      or (
        (select private.current_school_role()) = 'teacher'
        and exists (
          select 1 from public.courses c
          where c.school_id = students.school_id
            and c.classe_id = students.classe_id
            and c.teacher_id = (select private.current_teacher_id())
            and c.is_demo is false
            and c.archived_at is null
        )
      )
    )
  )
);
create policy "school staff manage students" on public.students
for all to authenticated
using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and is_demo is false
      and (select private.current_school_role()) in ('director','admin','registrar'))
)
with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and is_demo is false
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

-- Courses: teachers only see their own timetable and can never edit course records.
create policy "school roles read courses" on public.courses
for select to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
    and (
      (select private.current_school_role()) in ('director','admin','registrar')
      or ((select private.current_school_role()) = 'teacher'
          and teacher_id = (select private.current_teacher_id()))
    )
  )
);
create policy "school staff manage courses" on public.courses
for all to authenticated
using (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and is_demo is false
      and (select private.current_school_role()) in ('director','admin','registrar'))
)
with check (
  (select private.is_platform_admin())
  or (school_id = (select private.current_school_id()) and is_demo is false
      and (select private.current_school_role()) in ('director','admin','registrar'))
);

-- Attendance: teachers may create attendance only for their own assigned courses.
create policy "school roles read attendance" on public.attendance
for select to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and exists (
      select 1 from public.students s
      where s.id = attendance.student_id and s.school_id = attendance.school_id and s.is_demo is false
    )
    and exists (
      select 1 from public.courses c
      where c.id = attendance.course_id and c.school_id = attendance.school_id and c.is_demo is false
        and (
          (select private.current_school_role()) in ('director','admin','registrar')
          or (c.teacher_id = (select private.current_teacher_id())
              and (select private.current_school_role()) = 'teacher')
        )
        and exists (
          select 1 from public.students s
          where s.id = attendance.student_id
            and s.school_id = attendance.school_id
            and s.classe_id = c.classe_id
        )
    )
  )
);
create policy "school staff insert attendance" on public.attendance
for insert to authenticated
with check (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and exists (
      select 1 from public.courses c
      where c.id = attendance.course_id and c.school_id = attendance.school_id and c.is_demo is false
        and (
          (select private.current_school_role()) in ('director','admin','registrar')
          or (c.teacher_id = (select private.current_teacher_id())
              and (select private.current_school_role()) = 'teacher')
        )
        and exists (
          select 1 from public.students s
          where s.id = attendance.student_id
            and s.school_id = attendance.school_id
            and s.classe_id = c.classe_id
        )
    )
  )
);
create policy "school leadership update attendance" on public.attendance
for update to authenticated
using ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin','registrar')))
with check ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin','registrar')));
create policy "school leadership delete attendance" on public.attendance
for delete to authenticated
using ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin')));

-- Financial records are available only to leadership and accounting staff.
create policy "finance roles read fees" on public.fees
for select to authenticated
using ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and
   (select private.current_school_role()) in ('director','admin','accountant','registrar')));
create policy "school staff manage fees" on public.fees
for all to authenticated
using ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin','registrar')))
with check ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin','registrar')));

create policy "finance roles read payments" on public.payments
for select to authenticated
using ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and
   (select private.current_school_role()) in ('director','admin','accountant','registrar')));
create policy "finance roles manage payments" on public.payments
for all to authenticated
using ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin','accountant')))
with check ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin','accountant')));

create policy "finance roles read expenses" on public.expenses
for select to authenticated
using ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin','accountant')));
create policy "finance roles manage expenses" on public.expenses
for all to authenticated
using ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin','accountant')))
with check ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin','accountant')));

create policy "school staff read teachers" on public.teachers
for select to authenticated
using ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and is_demo is false
   and (select private.current_school_role()) in ('director','admin','registrar','accountant')));
create policy "school leadership manage teachers" on public.teachers
for all to authenticated
using ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and is_demo is false
   and (select private.current_school_role()) in ('director','admin')))
with check ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and is_demo is false
   and (select private.current_school_role()) in ('director','admin')));

create policy "teacher activity read scoped" on public.teacher_activities
for select to authenticated
using ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and is_demo is false
   and ((select private.current_school_role()) in ('director','admin')
        or (
          teacher_id = (select private.current_teacher_id())
          and (select private.current_school_role()) = 'teacher'
          and (
            classe_id is null
            or exists (
              select 1 from public.courses c
              where c.school_id = teacher_activities.school_id
                and c.classe_id = teacher_activities.classe_id
                and c.teacher_id = teacher_activities.teacher_id
                and c.is_demo is false
                and c.archived_at is null
            )
          )
        ))));
create policy "teacher activity insert scoped" on public.teacher_activities
for insert to authenticated
with check ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and is_demo is false
   and ((select private.current_school_role()) in ('director','admin')
        or (
          teacher_id = (select private.current_teacher_id())
          and (select private.current_school_role()) = 'teacher'
          and (
            classe_id is null
            or exists (
              select 1 from public.courses c
              where c.school_id = teacher_activities.school_id
                and c.classe_id = teacher_activities.classe_id
                and c.teacher_id = teacher_activities.teacher_id
                and c.is_demo is false
                and c.archived_at is null
            )
          )
        ))));

create policy "payroll read scoped" on public.teacher_payrolls
for select to authenticated
using ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and is_demo is false
   and ((select private.current_school_role()) in ('director','admin','accountant')
        or (teacher_id = (select private.current_teacher_id()) and (select private.current_school_role()) = 'teacher'))));
create policy "payroll insert scoped" on public.teacher_payrolls
for insert to authenticated
with check ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and is_demo is false
   and (select private.current_school_role()) in ('director','admin','accountant')));

create policy "school leadership read audit" on public.audit_logs
for select to authenticated
using ((select private.is_platform_admin()) or
  (school_id = (select private.current_school_id()) and (select private.current_school_role()) in ('director','admin')));

-- New tenant uploads must use this private bucket and the school UUID as the
-- first object-path segment: <school_uuid>/<resource>/<filename>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('school-documents', 'school-documents', false, 10485760,
        array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "school documents read own school" on storage.objects;
create policy "school documents read own school" on storage.objects
for select to authenticated
using (
  bucket_id = 'school-documents'
  and (storage.foldername(name))[1] = (select private.current_school_id())::text
  and (select private.current_school_role()) in ('director','admin','accountant','registrar')
);

drop policy if exists "school documents upload own school" on storage.objects;
create policy "school documents upload own school" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'school-documents'
  and (storage.foldername(name))[1] = (select private.current_school_id())::text
  and (select private.current_school_role()) in ('director','admin','accountant','registrar')
);

drop policy if exists "school documents update own school" on storage.objects;
create policy "school documents update own school" on storage.objects
for update to authenticated
using (
  bucket_id = 'school-documents'
  and (storage.foldername(name))[1] = (select private.current_school_id())::text
  and (select private.current_school_role()) in ('director','admin','accountant','registrar')
)
with check (
  bucket_id = 'school-documents'
  and (storage.foldername(name))[1] = (select private.current_school_id())::text
  and (select private.current_school_role()) in ('director','admin','accountant','registrar')
);

drop policy if exists "school documents delete own school" on storage.objects;
create policy "school documents delete own school" on storage.objects
for delete to authenticated
using (
  bucket_id = 'school-documents'
  and (storage.foldername(name))[1] = (select private.current_school_id())::text
  and (select private.current_school_role()) in ('director','admin')
);

commit;
