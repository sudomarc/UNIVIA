-- Scope recurring course conflict detection to one school.
-- The original single-school trigger was global; comparing room names across
-- tenants would create false conflicts after schools became independent.

create or replace function private.prevent_course_schedule_conflicts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.archived_at is not null then
    return new;
  end if;

  perform pg_advisory_xact_lock(
    74002,
    pg_catalog.hashtext(new.school_id::text || ':' || new.jour_semaine::text || ':' || new.is_demo::text)
  );

  if exists (
    select 1
    from public.courses as c
    where c.id is distinct from new.id
      and c.school_id = new.school_id
      and c.is_demo = new.is_demo
      and c.archived_at is null
      and c.jour_semaine = new.jour_semaine
      and new.heure_debut < c.heure_fin
      and new.heure_fin > c.heure_debut
      and (
        c.classe_id = new.classe_id
        or (new.teacher_id is not null and c.teacher_id = new.teacher_id)
        or (
          nullif(lower(btrim(coalesce(new.enseignant, ''))), '') is not null
          and lower(btrim(coalesce(c.enseignant, ''))) = lower(btrim(new.enseignant))
        )
        or (
          nullif(lower(btrim(coalesce(new.salle, ''))), '') is not null
          and lower(btrim(coalesce(c.salle, ''))) = lower(btrim(new.salle))
        )
      )
  ) then
    raise exception 'course_schedule_conflict'
      using errcode = '23P01';
  end if;

  return new;
end;
$$;


-- Preserve the tenant and school-role context in the append-only audit trail.
create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb;
  new_row jsonb;
  row_id uuid;
  row_school_id uuid;
  actor_role text;
begin
  if tg_op = 'INSERT' then
    new_row := to_jsonb(new);
    row_id := (new_row ->> 'id')::uuid;
    row_school_id := nullif(new_row ->> 'school_id', '')::uuid;
  elsif tg_op = 'UPDATE' then
    old_row := to_jsonb(old);
    new_row := to_jsonb(new);
    row_id := (new_row ->> 'id')::uuid;
    row_school_id := nullif(new_row ->> 'school_id', '')::uuid;
  else
    old_row := to_jsonb(old);
    row_id := (old_row ->> 'id')::uuid;
    row_school_id := nullif(old_row ->> 'school_id', '')::uuid;
  end if;

  if row_school_id is null then
    raise exception 'audit_school_context_missing'
      using errcode = '23502';
  end if;

  if tg_table_name = 'students' then
    old_row := old_row - 'code_qr' - 'photo_url' - 'email' - 'telephone';
    new_row := new_row - 'code_qr' - 'photo_url' - 'email' - 'telephone';
  end if;

  actor_role := coalesce(
    (select private.current_school_role()),
    (select private.current_app_role())
  );

  insert into public.audit_logs (
    school_id, actor_id, actor_role, action, entity_table, entity_id, old_data, new_data
  ) values (
    row_school_id, (select auth.uid()), actor_role, tg_op, tg_table_name, row_id, old_row, new_row
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.audit_row_change() from public, anon, authenticated;
