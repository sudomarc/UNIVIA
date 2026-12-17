-- UNIVIA — Cycle de vie des inscriptions et historique des transitions (#171).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Statuts canoniques brouillon/en attente/validé/suspendu/clôturé ajoutés
-- sans réécrire les statuts historiques (active/graduated/withdrawn/
-- deferred). Chaque transition est historisée avec acteur, rôle, motif
-- et horodatage ; l'historique est non supprimable par les rôles scolaires.
-- Les règles académiques versionnées/source/validateur existent déjà
-- (20261219000000) : rien n'est inventé ici.

begin;

alter table public.administrative_enrollments
  drop constraint if exists administrative_enrollments_status_check;
alter table public.administrative_enrollments
  add constraint administrative_enrollments_status_check
  check (status in (
    'draft', 'pending', 'validated', 'suspended', 'closed',
    'active', 'graduated', 'withdrawn', 'deferred'
  ));

create table if not exists public.enrollment_status_events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  administrative_enrollment_id uuid not null,
  from_status text not null check (from_status in (
    'draft', 'pending', 'validated', 'suspended', 'closed',
    'active', 'graduated', 'withdrawn', 'deferred'
  )),
  to_status text not null check (to_status in (
    'draft', 'pending', 'validated', 'suspended', 'closed',
    'active', 'graduated', 'withdrawn', 'deferred'
  )),
  actor_id uuid not null references auth.users(id) on delete restrict,
  actor_role text not null check (actor_role in ('registrar', 'director', 'admin')),
  reason text check (reason is null or length(btrim(reason)) between 3 and 500),
  created_at timestamptz not null default now(),
  check (from_status <> to_status),
  check (to_status not in ('suspended', 'closed', 'withdrawn') or reason is not null),
  constraint enrollment_status_events_enrollment_school_fk
    foreign key (administrative_enrollment_id, school_id)
    references public.administrative_enrollments (id, school_id)
    on delete restrict
);

create index if not exists enrollment_status_events_enrollment_idx
  on public.enrollment_status_events (school_id, administrative_enrollment_id, created_at desc);

alter table public.enrollment_status_events enable row level security;
revoke all on public.enrollment_status_events from anon, authenticated;
-- Lecture + ajout uniquement : aucune mise à jour ni suppression de l'historique.
grant select, insert on public.enrollment_status_events to authenticated;
grant all on public.enrollment_status_events to service_role;

drop policy if exists "academic roles manage enrollment events"
  on public.enrollment_status_events;
create policy "academic roles manage enrollment events"
  on public.enrollment_status_events
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'registrar')
  );

drop policy if exists "academic roles append enrollment events"
  on public.enrollment_status_events;
create policy "academic roles append enrollment events"
  on public.enrollment_status_events
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'registrar')
    and actor_id = (select auth.uid())
  );

commit;
