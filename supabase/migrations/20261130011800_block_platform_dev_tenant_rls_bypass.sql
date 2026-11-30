-- Platform DEV is not a school member and must not bypass tenant RLS.
-- Platform metadata is accessed only through explicit, server-side platform APIs.
-- Any future support access must be scoped, time-bound, justified and audited.

begin;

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

create or replace function private.current_school_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.school_id
  from public.school_memberships m
  where m.user_id = (select auth.uid())
    and m.status = 'active'
    and not exists (
      select 1 from public.app_user_roles r
      where r.user_id = (select auth.uid())
        and r.role = 'dev'
    )
  limit 1
$$;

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
    and not exists (
      select 1 from public.app_user_roles r
      where r.user_id = (select auth.uid())
        and r.role = 'dev'
    )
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
    and not exists (
      select 1 from public.app_user_roles r
      where r.user_id = (select auth.uid())
        and r.role = 'dev'
    )
  limit 1
$$;

commit;
