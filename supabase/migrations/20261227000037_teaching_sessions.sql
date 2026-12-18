-- UNIVIA — Séances datées rattachées aux affectations (#182).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Une séance vaut pour une affectation enseignant–UE/EC–groupe datée,
-- avec salle et capacité configurées par l'établissement. Les conflits
-- enseignant/groupe/salle/capacité sont détectés côté serveur avant
-- enregistrement (intervalles semi-ouverts : l'adjacence est acceptée).
-- Annulation motivée, jamais de suppression.

begin;

create table if not exists public.teaching_sessions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  teaching_assignment_id uuid not null,
  teacher_id uuid not null,
  student_group_id uuid,
  room text check (room is null or length(btrim(room)) between 1 and 120),
  room_capacity integer check (room_capacity is null or room_capacity > 0),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'cancelled')),
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id) on delete set null,
  cancel_reason text
    check (cancel_reason is null or length(btrim(cancel_reason)) between 3 and 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (status <> 'cancelled' or (cancelled_at is not null and cancel_reason is not null)),
  constraint teaching_sessions_assignment_school_fk
    foreign key (teaching_assignment_id, school_id)
    references public.teaching_assignments (id, school_id)
    on delete restrict,
  constraint teaching_sessions_teacher_school_fk
    foreign key (school_id, teacher_id)
    references public.teachers (school_id, id)
    on delete restrict,
  constraint teaching_sessions_group_school_fk
    foreign key (student_group_id, school_id)
    references public.student_groups (id, school_id)
    on delete restrict
);

create unique index if not exists teaching_sessions_id_school_uidx
  on public.teaching_sessions (id, school_id);
create index if not exists teaching_sessions_school_time_idx
  on public.teaching_sessions (school_id, starts_at)
  where status = 'scheduled';
create index if not exists teaching_sessions_teacher_time_idx
  on public.teaching_sessions (school_id, teacher_id, starts_at)
  where status = 'scheduled';

alter table public.teaching_sessions enable row level security;
revoke all on public.teaching_sessions from anon, authenticated;
grant select, insert, update on public.teaching_sessions to authenticated;
grant all on public.teaching_sessions to service_role;

drop policy if exists "academic roles read teaching sessions"
  on public.teaching_sessions;
create policy "academic roles read teaching sessions"
  on public.teaching_sessions
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'registrar', 'teacher')
  );

drop policy if exists "academic roles write teaching sessions"
  on public.teaching_sessions;
create policy "academic roles write teaching sessions"
  on public.teaching_sessions
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'registrar')
  );

drop policy if exists "academic roles update teaching sessions"
  on public.teaching_sessions;
create policy "academic roles update teaching sessions"
  on public.teaching_sessions
  for update to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'registrar')
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'registrar')
  );

commit;
