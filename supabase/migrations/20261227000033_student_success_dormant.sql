-- UNIVIA — Suivi de réussite étudiante et interventions dormants (#460).
-- Migration additive. Application Production uniquement après
-- autorisation explicite, sauvegarde vérifiée, plan de retour et revue
-- humaine (#130).
--
-- Désactivé par défaut : activation seulement après ateliers métier,
-- matrice de rôles/visibilité et durée de conservation validés par
-- l'établissement. Aucun score opaque, aucune décision académique ou
-- disciplinaire automatique : un signal ne propose qu'un
-- accompagnement, avec faits explicables et règle versionnée. Notes
-- confidentielles séparées du reporting général.

begin;

create table if not exists public.advising_settings (
  school_id uuid primary key
    references public.schools(id) on delete restrict,
  enabled boolean not null default false,
  workshop_reference text
    check (workshop_reference is null
      or length(btrim(workshop_reference)) between 3 and 200),
  role_matrix_reference text
    check (role_matrix_reference is null
      or length(btrim(role_matrix_reference)) between 3 and 200),
  retention_days integer
    check (retention_days is null or retention_days between 1 and 3650),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (enabled = false or (
    workshop_reference is not null
    and role_matrix_reference is not null
    and retention_days is not null
  ))
);

create table if not exists public.advising_signal_rules (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  source text not null check (source in (
    'absences', 'progression', 'published_results', 'incomplete_admin_steps'
  )),
  version integer not null check (version >= 1),
  threshold numeric not null check (threshold >= 0),
  explanation text not null
    check (length(btrim(explanation)) between 10 and 1000),
  status text not null default 'draft'
    check (status in ('draft', 'approved', 'disabled')),
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (school_id, source, version),
  check (status <> 'approved'
    or (approved_by is not null and approved_at is not null))
);

create table if not exists public.advising_cases (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null
    references public.students(id) on delete restrict,
  advisor_user_id uuid references auth.users(id) on delete set null,
  motive text not null check (length(btrim(motive)) between 3 and 500),
  status text not null default 'open'
    check (status in (
      'open', 'in_progress', 'waiting_student', 'closed', 'cancelled'
    )),
  due_on date,
  signal_rule_id uuid
    references public.advising_signal_rules(id) on delete restrict,
  signal_facts jsonb
    check (signal_facts is null or jsonb_typeof(signal_facts) = 'object'),
  outcome text check (outcome is null or length(outcome) <= 1000),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  check (status <> 'closed' or closed_at is not null)
);

-- Notes confidentielles d'accompagnement : table séparée, jamais
-- exposées au reporting général.
create table if not exists public.advising_case_notes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  case_id uuid not null
    references public.advising_cases(id) on delete restrict,
  author_user_id uuid not null references auth.users(id) on delete restrict,
  note text not null check (length(btrim(note)) between 1 and 5000),
  created_at timestamptz not null default now()
);

create table if not exists public.advising_actions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  case_id uuid not null
    references public.advising_cases(id) on delete restrict,
  action_type text not null check (action_type in (
    'case_opened', 'advisor_assigned', 'meeting', 'follow_up',
    'status_changed', 'closed', 'cancelled', 'facts_corrected'
  )),
  actor_user_id uuid references auth.users(id) on delete set null,
  detail text check (detail is null or length(btrim(detail)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists advising_rules_school_idx
  on public.advising_signal_rules (school_id, source, status);
create index if not exists advising_cases_school_idx
  on public.advising_cases (school_id, status, due_on);
create index if not exists advising_cases_advisor_idx
  on public.advising_cases (school_id, advisor_user_id, status);
create index if not exists advising_notes_case_idx
  on public.advising_case_notes (school_id, case_id, created_at);
create index if not exists advising_actions_case_idx
  on public.advising_actions (school_id, case_id, created_at);

alter table public.advising_settings enable row level security;
alter table public.advising_signal_rules enable row level security;
alter table public.advising_cases enable row level security;
alter table public.advising_case_notes enable row level security;
alter table public.advising_actions enable row level security;
revoke all on public.advising_settings, public.advising_signal_rules,
  public.advising_cases, public.advising_case_notes, public.advising_actions
  from anon, authenticated;
grant all on public.advising_settings, public.advising_signal_rules,
  public.advising_cases
  to service_role;
-- Notes et historique append-only : ni modification ni suppression.
grant select, insert on public.advising_case_notes, public.advising_actions
  to service_role;

commit;
