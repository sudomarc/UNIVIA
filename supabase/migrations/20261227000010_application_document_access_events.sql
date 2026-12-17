-- UNIVIA — Journal d'accès aux pièces de candidature (#175).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Consultation, téléchargement, remplacement et suppression des pièces
-- privées sont journalisés avec acteur et horodatage. Historique
-- append-only : aucune mise à jour ni suppression par les rôles applicatifs.
-- Aucun contenu de pièce n'est stocké ici.

begin;

create table if not exists public.application_document_access_events (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete restrict,
  document_id uuid references public.application_documents(id) on delete set null,
  actor_id uuid not null references auth.users(id) on delete restrict,
  actor_role text not null check (actor_role in ('candidate', 'admissions', 'registrar', 'director', 'admin')),
  action text not null check (action in ('viewed', 'downloaded', 'replaced', 'deleted')),
  created_at timestamptz not null default now()
);

create index if not exists application_document_access_events_application_idx
  on public.application_document_access_events (application_id, created_at desc);

alter table public.application_document_access_events enable row level security;
revoke all on public.application_document_access_events from anon, authenticated;
grant select, insert on public.application_document_access_events to authenticated;
grant all on public.application_document_access_events to service_role;

-- Le candidat journalise et relit uniquement les accès à ses propres pièces.
drop policy if exists "candidate journal own document access"
  on public.application_document_access_events;
create policy "candidate journal own document access"
  on public.application_document_access_events
  for insert to authenticated
  with check (
    actor_id = (select auth.uid())
    and actor_role = 'candidate'
    and exists (
      select 1 from public.applications a
      where a.id = application_id and a.candidate_id = (select auth.uid())
    )
  );

drop policy if exists "candidate read own document access"
  on public.application_document_access_events;
create policy "candidate read own document access"
  on public.application_document_access_events
  for select to authenticated
  using (
    exists (
      select 1 from public.applications a
      where a.id = application_id and a.candidate_id = (select auth.uid())
    )
  );

commit;
