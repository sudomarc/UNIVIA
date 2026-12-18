-- UNIVIA — Stages, mémoires, recherche et alumni dormants (#442).
-- Migration additive. Application Production uniquement après
-- autorisation explicite, sauvegarde vérifiée, plan de retour et revue
-- humaine (#130).
--
-- Module de phase avancée désactivé par défaut. Aucun partenariat,
-- décision de jury ou statistique d'insertion inventés. Le statut
-- alumni référence le dossier étudiant sans le supprimer ni le
-- réécrire ; consentement aux communications faux par défaut.
-- Documents privés : références de stockage seulement, jamais d'URL
-- publique.

begin;

create table if not exists public.career_settings (
  school_id uuid primary key
    references public.schools(id) on delete restrict,
  enabled boolean not null default false,
  validated_need_reference text
    check (validated_need_reference is null
      or length(btrim(validated_need_reference)) between 3 and 200),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (enabled = false or validated_need_reference is not null)
);

create table if not exists public.career_partners (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 300),
  agreement_reference text
    check (agreement_reference is null
      or length(btrim(agreement_reference)) between 3 and 200),
  contact_name text check (contact_name is null or length(contact_name) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.internships (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null
    references public.students(id) on delete restrict,
  partner_id uuid references public.career_partners(id) on delete restrict,
  academic_tutor_user_id uuid references auth.users(id) on delete set null,
  professional_tutor_name text
    check (professional_tutor_name is null
      or length(professional_tutor_name) <= 200),
  starts_on date,
  ends_on date,
  status text not null default 'draft'
    check (status in (
      'draft', 'agreement_signed', 'in_progress', 'completed',
      'evaluated', 'cancelled'
    )),
  agreement_document_reference text
    check (agreement_document_reference is null
      or length(agreement_document_reference) <= 500),
  evaluation_reference text
    check (evaluation_reference is null
      or length(evaluation_reference) <= 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  check (status = 'draft' or status = 'cancelled' or (
    partner_id is not null
    and academic_tutor_user_id is not null
    and professional_tutor_name is not null
    and starts_on is not null and ends_on is not null
  ))
);

create table if not exists public.thesis_projects (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null
    references public.students(id) on delete restrict,
  title text not null check (length(btrim(title)) between 3 and 500),
  supervisor_user_id uuid references auth.users(id) on delete set null,
  status text not null default 'proposed'
    check (status in (
      'proposed', 'approved', 'in_progress', 'submitted', 'defended',
      'archived', 'rejected'
    )),
  jury_reference text
    check (jury_reference is null
      or length(btrim(jury_reference)) between 3 and 200),
  decision_reference text
    check (decision_reference is null
      or length(btrim(decision_reference)) between 3 and 200),
  defended_on date,
  report_document_reference text
    check (report_document_reference is null
      or length(report_document_reference) <= 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status not in ('defended', 'archived') or (
    jury_reference is not null
    and decision_reference is not null
    and defended_on is not null
  ))
);

create table if not exists public.research_projects (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  unit_name text not null check (length(btrim(unit_name)) between 1 and 300),
  title text not null check (length(btrim(title)) between 3 and 500),
  lead_user_id uuid references auth.users(id) on delete set null,
  status text not null default 'draft'
    check (status in ('draft', 'active', 'completed', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Alumni : référence le dossier étudiant d'origine, jamais supprimé ni
-- réécrit. Consentement aux communications faux par défaut.
create table if not exists public.alumni_profiles (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null
    references public.students(id) on delete restrict,
  graduation_reference text not null
    check (length(btrim(graduation_reference)) between 3 and 200),
  professional_email text
    check (professional_email is null or length(professional_email) <= 320),
  employer_name text
    check (employer_name is null or length(employer_name) <= 300),
  data_quality text not null default 'declarative'
    check (data_quality in ('confirmed', 'missing', 'declarative')),
  communications_consent boolean not null default false,
  consent_updated_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, student_id)
);

create table if not exists public.career_events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  event_type text not null check (event_type in (
    'internship_status_changed', 'tutor_changed', 'thesis_status_changed',
    'defense_recorded', 'alumni_created', 'consent_changed',
    'research_status_changed'
  )),
  internship_id uuid references public.internships(id) on delete restrict,
  thesis_id uuid references public.thesis_projects(id) on delete restrict,
  alumni_id uuid references public.alumni_profiles(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  detail text check (detail is null or length(btrim(detail)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists internships_school_idx
  on public.internships (school_id, status, starts_on);
create index if not exists thesis_school_idx
  on public.thesis_projects (school_id, status);
create index if not exists research_school_idx
  on public.research_projects (school_id, status);
create index if not exists alumni_school_idx
  on public.alumni_profiles (school_id, communications_consent);
create index if not exists career_events_school_idx
  on public.career_events (school_id, created_at desc);

alter table public.career_settings enable row level security;
alter table public.career_partners enable row level security;
alter table public.internships enable row level security;
alter table public.thesis_projects enable row level security;
alter table public.research_projects enable row level security;
alter table public.alumni_profiles enable row level security;
alter table public.career_events enable row level security;
revoke all on public.career_settings, public.career_partners,
  public.internships, public.thesis_projects, public.research_projects,
  public.alumni_profiles, public.career_events from anon, authenticated;
grant all on public.career_settings, public.career_partners,
  public.internships, public.thesis_projects, public.research_projects,
  public.alumni_profiles
  to service_role;
-- Historique append-only : ni modification ni suppression.
grant select, insert on public.career_events to service_role;

commit;
