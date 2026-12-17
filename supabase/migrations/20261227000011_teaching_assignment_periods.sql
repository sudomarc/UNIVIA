-- UNIVIA — Affectations pédagogiques datées, groupe et clôture historisée (#182).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Ajoute groupe, période de validité et clôture motivée aux affectations
-- enseignant–UE/EC, avec historique append-only des changements.
-- Aucune règle académique n'est inventée : périodes et groupes sont
-- configurés par l'établissement.

begin;

alter table public.teaching_assignments
  add column if not exists student_group_id uuid,
  add column if not exists starts_on date,
  add column if not exists ends_on date,
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by uuid references auth.users(id) on delete set null,
  add column if not exists close_reason text
    check (close_reason is null or length(btrim(close_reason)) between 3 and 500);

alter table public.teaching_assignments
  drop constraint if exists teaching_assignments_period_order_check;
alter table public.teaching_assignments
  add constraint teaching_assignments_period_order_check
  check (starts_on is null or ends_on is null or ends_on >= starts_on);

alter table public.teaching_assignments
  drop constraint if exists teaching_assignments_group_school_fk;
alter table public.teaching_assignments
  add constraint teaching_assignments_group_school_fk
  foreign key (student_group_id, school_id)
  references public.student_groups (id, school_id)
  on delete restrict;

create index if not exists teaching_assignments_group_idx
  on public.teaching_assignments (school_id, student_group_id)
  where student_group_id is not null;

create table if not exists public.teaching_assignment_events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  teaching_assignment_id uuid not null,
  action text not null check (action in ('created', 'modified', 'closed', 'reopened')),
  actor_id uuid not null references auth.users(id) on delete restrict,
  actor_role text not null check (actor_role in ('registrar', 'director', 'admin')),
  reason text check (reason is null or length(btrim(reason)) between 3 and 500),
  created_at timestamptz not null default now(),
  check (action <> 'closed' or reason is not null),
  constraint teaching_assignment_events_assignment_school_fk
    foreign key (teaching_assignment_id, school_id)
    references public.teaching_assignments (id, school_id)
    on delete restrict
);

create index if not exists teaching_assignment_events_assignment_idx
  on public.teaching_assignment_events (school_id, teaching_assignment_id, created_at desc);

alter table public.teaching_assignment_events enable row level security;
revoke all on public.teaching_assignment_events from anon, authenticated;
grant select, insert on public.teaching_assignment_events to authenticated;
grant all on public.teaching_assignment_events to service_role;

drop policy if exists "academic roles read assignment events"
  on public.teaching_assignment_events;
create policy "academic roles read assignment events"
  on public.teaching_assignment_events
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'registrar')
  );

drop policy if exists "academic roles append assignment events"
  on public.teaching_assignment_events;
create policy "academic roles append assignment events"
  on public.teaching_assignment_events
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'registrar')
    and actor_id = (select auth.uid())
  );

commit;
