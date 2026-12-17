-- UNIVIA — États de publication du catalogue public des formations (#174).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Ajoute l'archivage et la version publiée : ce que le candidat voit
-- sans authentification correspond à une version identifiable, et un
-- programme archivé ne réapparaît jamais dans le catalogue public.
-- Aucune donnée candidate n'est exposée par ces colonnes.

begin;

alter table public.admission_programs
  add column if not exists archived_at timestamptz,
  add column if not exists publication_version integer not null default 0
    check (publication_version >= 0),
  add column if not exists published_at timestamptz;

create index if not exists admission_programs_public_catalogue_idx
  on public.admission_programs (is_published, archived_at, application_closes_at)
  where is_published and archived_at is null;

commit;
