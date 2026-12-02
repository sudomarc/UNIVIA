begin;

alter table public.teachers
  rename column hourly_rate_gnf to rate_per_2_hours_gnf;
alter table public.teacher_payrolls
  rename column hourly_rate_gnf to rate_per_2_hours_gnf;

alter table public.teachers
  drop constraint if exists teachers_hourly_rate_gnf_check;
alter table public.teacher_payrolls
  drop constraint if exists teacher_payrolls_hourly_rate_gnf_check;

update public.teachers
  set rate_per_2_hours_gnf = rate_per_2_hours_gnf * 2;
update public.teacher_payrolls
  set rate_per_2_hours_gnf = rate_per_2_hours_gnf * 2;

alter table public.teachers
  add constraint teachers_rate_per_2_hours_gnf_check
    check (rate_per_2_hours_gnf between 0 and 2000000000);
alter table public.teacher_payrolls
  add constraint teacher_payrolls_rate_per_2_hours_gnf_check
    check (rate_per_2_hours_gnf between 0 and 2000000000);

create or replace function private.prepare_teacher_payroll_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_teacher_name text;
  current_rate_per_2_hours bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    74003,
    pg_catalog.hashtext(new.teacher_id::text || ':' || new.month_start::text)
  );

  select concat_ws(' ', nullif(btrim(t.prenom), ''), btrim(t.nom)), t.rate_per_2_hours_gnf
    into current_teacher_name, current_rate_per_2_hours
  from public.teachers t
  where t.id = new.teacher_id and t.is_demo = new.is_demo
  for update;
  if not found then
    raise exception 'teacher_demo_scope_mismatch' using errcode = '23514';
  end if;
  new.teacher_name := current_teacher_name;
  new.rate_per_2_hours_gnf := current_rate_per_2_hours;

  select coalesce(sum(a.hours), 0)::numeric(8,2)
    into new.total_hours
  from public.teacher_activities a
  where a.teacher_id = new.teacher_id
    and a.is_demo = new.is_demo
    and a.validated is true
    and a.attendance_status = 'present'
    and a.activity_date >= new.month_start
    and a.activity_date < (new.month_start + interval '1 month')::date;
  new.salary_gnf := round(new.total_hours * new.rate_per_2_hours_gnf / 2)::bigint;
  return new;
end;
$$;
revoke all on function private.prepare_teacher_payroll_snapshot() from public, anon, authenticated;

commit;
