-- UNIVIA — Devoirs donnés par l'enseignant à ses groupes (#537).
-- Migration additive. NON appliquée en Production : autorisation
-- explicite, sauvegarde vérifiée et revue humaine requises (#130),
-- notée au runbook section 9.

begin;

create table if not exists public.course_homework (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  teaching_assignment_id uuid not null,
  teacher_id uuid not null,
  student_group_id uuid,
  title text not null check (length(btrim(title)) between 3 and 160),
  instructions text not null check (length(btrim(instructions)) between 3 and 2000),
  due_date date not null,
  status text not null default 'published'
    check (status in ('published', 'cancelled')),
  cancelled_at timestamptz,
  cancel_reason text check (cancel_reason is null or length(btrim(cancel_reason)) between 3 and 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (status <> 'cancelled' or (cancelled_at is not null and cancel_reason is not null)),
  constraint course_homework_assignment_school_fk
    foreign key (teaching_assignment_id, school_id)
    references public.teaching_assignments (id, school_id)
    on delete restrict,
  constraint course_homework_teacher_school_fk
    foreign key (school_id, teacher_id)
    references public.teachers (school_id, id)
    on delete restrict
);

create index if not exists course_homework_school_due_idx
  on public.course_homework (school_id, due_date)
  where status = 'published';
create index if not exists course_homework_teacher_idx
  on public.course_homework (school_id, teacher_id, due_date);

alter table public.course_homework enable row level security;
revoke all on public.course_homework from anon, authenticated;
grant select, insert, update on public.course_homework to authenticated;
grant all on public.course_homework to service_role;

drop policy if exists "course homework read tenant pedagogical" on public.course_homework;
create policy "course homework read tenant pedagogical"
  on public.course_homework
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'registrar', 'teacher')
  );

drop policy if exists "course homework write teacher or academic" on public.course_homework;
create policy "course homework write teacher or academic"
  on public.course_homework
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'registrar', 'teacher')
    and created_by = (select auth.uid())
  );

drop policy if exists "course homework update teacher or academic" on public.course_homework;
create policy "course homework update teacher or academic"
  on public.course_homework
  for update to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'registrar', 'teacher')
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role())
      in ('director', 'admin', 'registrar', 'teacher')
  );

commit;
