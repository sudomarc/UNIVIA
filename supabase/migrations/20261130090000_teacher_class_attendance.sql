begin;

alter table public.courses
  add column if not exists teacher_attendance_tracking_from date not null default current_date;

alter table public.teacher_activities
  add column if not exists course_id uuid references public.courses(id) on delete restrict,
  add column if not exists planned_hours numeric(5,2),
  add column if not exists attendance_status text not null default 'present';

alter table public.teacher_activities
  drop constraint if exists teacher_activities_hours_check,
  add constraint teacher_activities_hours_check
    check (hours >= 0 and hours <= 24),
  add constraint teacher_activity_session_check check (
    (
      course_id is null
      and attendance_status = 'present'
      and planned_hours is null
      and hours > 0
    )
    or (
      course_id is not null
      and planned_hours is not null
      and planned_hours between 0.01 and 24
      and (
        (attendance_status = 'present' and hours > 0 and hours <= planned_hours)
        or (attendance_status in ('absent', 'cancelled') and hours = 0)
      )
    )
  );

create unique index if not exists teacher_activities_course_session_idx
  on public.teacher_activities (course_id, activity_date)
  where course_id is not null;
create index if not exists teacher_activities_attendance_month_idx
  on public.teacher_activities (is_demo, activity_date, course_id)
  where course_id is not null;

create or replace function private.validate_teacher_activity_course_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  course_teacher_id uuid;
  course_class_id uuid;
  course_is_demo boolean;
  course_weekday integer;
  course_planned_hours numeric(5,2);
begin
  if new.course_id is null then
    return new;
  end if;

  select c.teacher_id, c.classe_id, c.is_demo, c.jour_semaine,
    round((extract(epoch from (c.heure_fin - c.heure_debut)) / 3600)::numeric, 2)
    into course_teacher_id, course_class_id, course_is_demo, course_weekday, course_planned_hours
  from public.courses c
  where c.id = new.course_id;

  if not found
    or course_teacher_id is distinct from new.teacher_id
    or course_class_id is distinct from new.classe_id
    or course_is_demo is distinct from new.is_demo
    or course_weekday is distinct from extract(dow from new.activity_date)::integer
    or course_planned_hours is distinct from new.planned_hours
  then
    raise exception 'teacher_course_assignment_mismatch' using errcode = '23514';
  end if;

  return new;
end;
$$;
revoke all on function private.validate_teacher_activity_course_assignment() from public, anon, authenticated;
drop trigger if exists validate_teacher_activity_course_assignment on public.teacher_activities;
create trigger validate_teacher_activity_course_assignment
  before insert or update of course_id, teacher_id, classe_id, is_demo, activity_date, planned_hours
  on public.teacher_activities
  for each row execute function private.validate_teacher_activity_course_assignment();

create or replace function private.reset_teacher_attendance_tracking_start()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.classe_id is distinct from old.classe_id
    or new.teacher_id is distinct from old.teacher_id
    or new.jour_semaine is distinct from old.jour_semaine
    or new.heure_debut is distinct from old.heure_debut
    or new.heure_fin is distinct from old.heure_fin
    or new.archived_at is distinct from old.archived_at
  then
    new.teacher_attendance_tracking_from := current_date;
  end if;
  return new;
end;
$$;
revoke all on function private.reset_teacher_attendance_tracking_start() from public, anon, authenticated;
drop trigger if exists reset_teacher_attendance_tracking_start on public.courses;
create trigger reset_teacher_attendance_tracking_start
  before update of classe_id, teacher_id, jour_semaine, heure_debut, heure_fin, archived_at
  on public.courses
  for each row execute function private.reset_teacher_attendance_tracking_start();

create or replace function private.prepare_teacher_payroll_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_teacher_name text;
  current_hourly_rate bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    74003,
    pg_catalog.hashtext(new.teacher_id::text || ':' || new.month_start::text)
  );

  select concat_ws(' ', nullif(btrim(t.prenom), ''), btrim(t.nom)), t.hourly_rate_gnf
    into current_teacher_name, current_hourly_rate
  from public.teachers t
  where t.id = new.teacher_id and t.is_demo = new.is_demo
  for update;
  if not found then
    raise exception 'teacher_demo_scope_mismatch' using errcode = '23514';
  end if;
  new.teacher_name := current_teacher_name;
  new.hourly_rate_gnf := current_hourly_rate;

  select coalesce(sum(a.hours), 0)::numeric(8,2)
    into new.total_hours
  from public.teacher_activities a
  where a.teacher_id = new.teacher_id
    and a.is_demo = new.is_demo
    and a.validated is true
    and a.attendance_status = 'present'
    and a.activity_date >= new.month_start
    and a.activity_date < (new.month_start + interval '1 month')::date;
  new.salary_gnf := round(new.total_hours * new.hourly_rate_gnf)::bigint;
  return new;
end;
$$;
revoke all on function private.prepare_teacher_payroll_snapshot() from public, anon, authenticated;

create or replace function private.prevent_teacher_session_edit_on_validation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.validated is false and new.validated is true and (
    new.course_id is distinct from old.course_id
    or new.planned_hours is distinct from old.planned_hours
    or new.attendance_status is distinct from old.attendance_status
  ) then
    raise exception 'teacher_activity_validation_only' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.prevent_teacher_session_edit_on_validation() from public, anon, authenticated;
drop trigger if exists prevent_teacher_session_edit_on_validation on public.teacher_activities;
create trigger prevent_teacher_session_edit_on_validation
  before update on public.teacher_activities
  for each row execute function private.prevent_teacher_session_edit_on_validation();

commit;
