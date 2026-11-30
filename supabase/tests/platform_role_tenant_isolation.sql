-- Read-only post-migration assertions for platform/tenant role separation.
-- Do not use this file to provision test users or write application data.

do $$
declare
  platform_admin_definition text;
  school_id_definition text;
  school_role_definition text;
  teacher_id_definition text;
begin
  if private.is_platform_admin() is distinct from false then
    raise exception 'platform_dev_must_not_bypass_tenant_rls';
  end if;

  select pg_get_functiondef('private.current_school_id()'::regprocedure)
    into school_id_definition;
  select pg_get_functiondef('private.current_school_role()'::regprocedure)
    into school_role_definition;
  select pg_get_functiondef('private.current_teacher_id()'::regprocedure)
    into teacher_id_definition;
  select pg_get_functiondef('private.is_platform_admin()'::regprocedure)
    into platform_admin_definition;

  if lower(platform_admin_definition) not like '%select false%' then
    raise exception 'platform_admin_rls_bypass_must_remain_disabled';
  end if;

  if lower(school_id_definition) not like '%not exists%'
     or lower(school_id_definition) not like '%r.role = ''dev''%' then
    raise exception 'current_school_id_must_exclude_platform_dev';
  end if;

  if lower(school_role_definition) not like '%not exists%'
     or lower(school_role_definition) not like '%r.role = ''dev''%' then
    raise exception 'current_school_role_must_exclude_platform_dev';
  end if;

  if lower(teacher_id_definition) not like '%not exists%'
     or lower(teacher_id_definition) not like '%r.role = ''dev''%' then
    raise exception 'current_teacher_id_must_exclude_platform_dev';
  end if;
end;
$$;
