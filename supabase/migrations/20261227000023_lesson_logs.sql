-- UNIVIA — Cahier de texte numérique historisé (#433).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Chaque séance réalisée est rattachée à une affectation enseignant du
-- tenant ; toute correction crée une révision append-only, jamais
-- d'écrasement silencieux.

begin;

create table if not exists public.lesson_logs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  teacher_id uuid not null references public.teachers(id) on delete restrict,
  teaching_assignment_id uuid not null
    references public.teaching_assignments(id) on delete restrict,
  student_group_id uuid
    references public.student_groups(id) on delete restrict,
  session_date date not null,
  title text not null check (length(btrim(title)) between 2 and 200),
  content text not null check (length(btrim(content)) between 2 and 10000),
  syllabus_progress_percent integer not null
    check (syllabus_progress_percent between 0 and 100),
  resources jsonb not null default '[]'::jsonb
    check (jsonb_typeof(resources) = 'array'
      and jsonb_array_length(resources) <= 20),
  status text not null default 'draft'
    check (status in ('draft', 'published')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.lesson_log_revisions (
  id uuid primary key default gen_random_uuid(),
  lesson_log_id uuid not null
    references public.lesson_logs(id) on delete restrict,
  revision_no integer not null check (revision_no >= 1),
  reason text not null check (length(btrim(reason)) between 3 and 500),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  revised_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (lesson_log_id, revision_no)
);

create index if not exists lesson_logs_teacher_idx
  on public.lesson_logs (school_id, teacher_id, session_date desc);
create index if not exists lesson_logs_assignment_idx
  on public.lesson_logs (teaching_assignment_id, session_date desc);
create index if not exists lesson_log_revisions_log_idx
  on public.lesson_log_revisions (lesson_log_id, revision_no);

alter table public.lesson_logs enable row level security;
alter table public.lesson_log_revisions enable row level security;
revoke all on public.lesson_logs, public.lesson_log_revisions
  from anon, authenticated;
grant all on public.lesson_logs to service_role;
-- Révisions append-only : ni modification ni suppression.
grant select, insert on public.lesson_log_revisions to service_role;

commit;
