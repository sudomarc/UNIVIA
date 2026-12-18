-- UNIVIA — Administration de la publication du catalogue (#174).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- La policy historique autorisait la gestion par director/admin/registrar
-- mais aucun grant INSERT/UPDATE n'existait pour authenticated : la
-- publication était impossible hors service_role. Cette migration donne
-- les grants minimaux, ajoute le rôle admissions (service habilité,
-- capability admissions_write) sans retirer registrar, et fait poser
-- publication_version/published_at par trigger lors de chaque passage
-- non publié -> publié, pour que la version vue par les candidats soit
-- toujours celle qui a été explicitement publiée.

begin;

grant insert, update on public.admission_programs to authenticated;

drop policy if exists "school staff manage admission programs"
  on public.admission_programs;
create policy "school staff manage admission programs"
  on public.admission_programs
  for all to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'registrar', 'admissions')
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'registrar', 'admissions')
  );

create or replace function private.guard_admission_program_publication()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Archivage : un programme archivé n'est jamais publié.
  if new.archived_at is not null then
    new.is_published := false;
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.is_published then
      new.publication_version := greatest(coalesce(new.publication_version, 0), 1);
      new.published_at := coalesce(new.published_at, now());
    else
      new.publication_version := coalesce(new.publication_version, 0);
    end if;
    return new;
  end if;

  -- Passage non publié -> publié : nouvelle version visible candidat.
  -- Republier sans dépublier ne crée pas de version silencieuse, et la
  -- version ne peut jamais reculer.
  if new.is_published and not old.is_published then
    new.publication_version := old.publication_version + 1;
    new.published_at := now();
  else
    new.publication_version := greatest(
      old.publication_version,
      coalesce(new.publication_version, old.publication_version)
    );
    if not new.is_published then
      new.published_at := old.published_at;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.guard_admission_program_publication()
  from public, anon, authenticated;

drop trigger if exists admission_programs_publication_guard
  on public.admission_programs;
create trigger admission_programs_publication_guard
  before insert or update on public.admission_programs
  for each row execute function private.guard_admission_program_publication();

commit;
