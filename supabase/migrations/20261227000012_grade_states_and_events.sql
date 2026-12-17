-- UNIVIA — États de note, rattrapage et journal des notes (#185).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Absence/dispense/note manquante sont des états explicites, jamais un
-- zéro inventé : le score devient nullable et contraint par l'état.
-- Les corrections de notes validées/publiées exigent un motif et sont
-- journalisées en append-only. Aucun barème universel n'est introduit.

begin;

alter table public.student_assessment_grades
  add column if not exists grade_state text not null default 'present'
    check (grade_state in ('present', 'absent', 'dispense', 'manquante')),
  add column if not exists correction_reason text
    check (correction_reason is null
      or length(btrim(correction_reason)) between 3 and 500);

alter table public.student_assessment_grades
  alter column score drop not null;

alter table public.student_assessment_grades
  drop constraint if exists student_assessment_grades_score_state_check;
alter table public.student_assessment_grades
  add constraint student_assessment_grades_score_state_check
  check (
    (grade_state = 'present' and score is not null and score >= 0)
    or (grade_state <> 'present' and score is null)
  );

-- Type d'évaluation rattrapage, configurable comme les autres types.
alter table public.assessment_components
  drop constraint if exists assessment_components_assessment_type_check;
alter table public.assessment_components
  add constraint assessment_components_assessment_type_check
  check (assessment_type in (
    'examen_terminal', 'controle_continu', 'rattrapage',
    'projet', 'memoire', 'stage', 'oral'
  ));

create table if not exists public.student_grade_events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  grade_id uuid not null,
  action text not null check (action in ('entered', 'submitted', 'validated', 'corrected')),
  actor_id uuid not null references auth.users(id) on delete restrict,
  actor_role text not null check (actor_role in ('teacher', 'registrar', 'director', 'admin')),
  reason text check (reason is null or length(btrim(reason)) between 3 and 500),
  created_at timestamptz not null default now(),
  check (action <> 'corrected' or reason is not null),
  constraint student_grade_events_grade_school_fk
    foreign key (grade_id, school_id)
    references public.student_assessment_grades (id, school_id)
    on delete restrict
);

create index if not exists student_grade_events_grade_idx
  on public.student_grade_events (school_id, grade_id, created_at desc);

alter table public.student_grade_events enable row level security;
revoke all on public.student_grade_events from anon, authenticated;
grant select, insert on public.student_grade_events to authenticated;
grant all on public.student_grade_events to service_role;

drop policy if exists "academic roles read grade events"
  on public.student_grade_events;
create policy "academic roles read grade events"
  on public.student_grade_events
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'registrar', 'teacher')
  );

drop policy if exists "academic roles append grade events"
  on public.student_grade_events;
create policy "academic roles append grade events"
  on public.student_grade_events
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'registrar', 'teacher')
    and actor_id = (select auth.uid())
  );

commit;
