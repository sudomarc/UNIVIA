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
