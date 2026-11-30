-- Hardening: prevent cross-class attendance references and constrain
-- teacher activity records to the classes assigned to that teacher.
-- Apply to the existing Production project only after source review, CI checks,
-- a verified backup and explicit maintainer authorization; never auto-applied here.

begin;

drop policy if exists "school roles read attendance" on public.attendance;
create policy "school roles read attendance" on public.attendance
for select to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and exists (
      select 1
      from public.students s
      where s.id = attendance.student_id
        and s.school_id = attendance.school_id
        and s.is_demo is false
    )
    and exists (
      select 1
      from public.courses c
      join public.students s
        on s.id = attendance.student_id
       and s.school_id = attendance.school_id
       and s.classe_id = c.classe_id
      where c.id = attendance.course_id
        and c.school_id = attendance.school_id
        and c.is_demo is false
        and (
          (select private.current_school_role()) in ('director','admin','registrar')
          or (
            (select private.current_school_role()) = 'teacher'
            and c.teacher_id = (select private.current_teacher_id())
          )
        )
    )
  )
);

drop policy if exists "school staff insert attendance" on public.attendance;
create policy "school staff insert attendance" on public.attendance
for insert to authenticated
with check (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and exists (
      select 1
      from public.students s
      where s.id = attendance.student_id
        and s.school_id = attendance.school_id
        and s.is_demo is false
    )
    and exists (
      select 1
      from public.courses c
      join public.students s
        on s.id = attendance.student_id
       and s.school_id = attendance.school_id
       and s.classe_id = c.classe_id
      where c.id = attendance.course_id
        and c.school_id = attendance.school_id
        and c.is_demo is false
        and (
          (select private.current_school_role()) in ('director','admin','registrar')
          or (
            (select private.current_school_role()) = 'teacher'
            and c.teacher_id = (select private.current_teacher_id())
          )
        )
    )
  )
);

drop policy if exists "school leadership update attendance" on public.attendance;
create policy "school leadership update attendance" on public.attendance
for update to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director','admin','registrar')
    and exists (
      select 1
      from public.students s
      join public.courses c
        on c.school_id = attendance.school_id
       and c.classe_id = s.classe_id
      where s.id = attendance.student_id
        and s.school_id = attendance.school_id
        and s.is_demo is false
        and c.id = attendance.course_id
        and c.is_demo is false
    )
  )
)
with check (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director','admin','registrar')
    and exists (
      select 1
      from public.students s
      join public.courses c
        on c.school_id = attendance.school_id
       and c.classe_id = s.classe_id
      where s.id = attendance.student_id
        and s.school_id = attendance.school_id
        and s.is_demo is false
        and c.id = attendance.course_id
        and c.is_demo is false
    )
  )
);

drop policy if exists "school leadership delete attendance" on public.attendance;
create policy "school leadership delete attendance" on public.attendance
for delete to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director','admin')
  )
);

-- Registrar manages fee schedules but does not receive payment ledger access.
drop policy if exists "finance roles read payments" on public.payments;
create policy "finance roles read payments" on public.payments
for select to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director','admin','accountant')
  )
);

drop policy if exists "teacher activity read scoped" on public.teacher_activities;
create policy "teacher activity read scoped" on public.teacher_activities
for select to authenticated
using (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
    and (
      (select private.current_school_role()) in ('director','admin')
      or (
        (select private.current_school_role()) = 'teacher'
        and teacher_id = (select private.current_teacher_id())
        and classe_id is not null
        and exists (
          select 1 from public.courses c
          where c.school_id = teacher_activities.school_id
            and c.classe_id = teacher_activities.classe_id
            and c.teacher_id = teacher_activities.teacher_id
            and c.is_demo is false
            and c.archived_at is null
        )
      )
    )
  )
);

drop policy if exists "teacher activity insert scoped" on public.teacher_activities;
create policy "teacher activity insert scoped" on public.teacher_activities
for insert to authenticated
with check (
  (select private.is_platform_admin())
  or (
    school_id = (select private.current_school_id())
    and is_demo is false
    and (
      (select private.current_school_role()) in ('director','admin')
      or (
        (select private.current_school_role()) = 'teacher'
        and teacher_id = (select private.current_teacher_id())
        and classe_id is not null
        and exists (
          select 1 from public.courses c
          where c.school_id = teacher_activities.school_id
            and c.classe_id = teacher_activities.classe_id
            and c.teacher_id = teacher_activities.teacher_id
            and c.is_demo is false
            and c.archived_at is null
        )
      )
    )
  )
);

commit;
