-- UNIVIA — Système d'admissions et candidatures.
-- Additive migration: préserve les tables existantes.
-- EXCEPTION PRÉ-DÉPLOIEMENT APPROUVÉE LE 2026-12-02 : correction ciblée autorisée par le mainteneur,
-- car cette migration n'est pas enregistrée dans l'historique Supabase Production. Ne pas généraliser cette exception.
-- À exécuter après 20261129003920_20261128235000_school_roles_storage.sql
-- et 20261201000000_lmd_foundation.sql (programmes et années académiques).

begin;

-- 1. CANDIDATS (comptes candidats - distincts des comptes scolaires)
create table if not exists public.candidates (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  password_hash text not null,
  full_name text not null,
  phone text,
  date_of_birth date,
  nationality text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  is_active boolean not null default true,
  -- Minimisation: pas de données sensibles inutiles
  constraint candidates_email_key unique (email)
);

-- 2. PROGRAMMES PUBLIÉS POUR ADMISSIONS (vue publique des programmes)
create table if not exists public.admission_programs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  program_id uuid not null references public.programs(id) on delete restrict,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  -- Configuration spécifique admissions
  is_published boolean not null default false,
  application_opens_at timestamptz,
  application_closes_at timestamptz,
  max_applications int,
  application_fee_gnf int default 0,
  -- Conditions et pièces requises
  required_documents jsonb not null default '[]'::jsonb,
  -- Prérequis académiques
  prerequisites text,
  -- Contact
  contact_email text,
  contact_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_programs_unique unique (school_id, program_id, academic_year_id)
);

-- 3. CANDIDATURES (dossiers de candidature)
create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  admission_program_id uuid not null references public.admission_programs(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete restrict,
  -- Référence unique non prédictible
  reference text not null unique,
  -- Statut de la candidature
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'under_review', 'additional_docs_requested', 'accepted', 'rejected', 'withdrawn', 'cancelled')),
  -- Données du formulaire (JSON flexible)
  form_data jsonb not null default '{}'::jsonb,
  -- Documents fournis
  documents jsonb not null default '[]'::jsonb,
  -- Notes administratives
  admin_notes text,
  -- Dates clés
  submitted_at timestamptz,
  reviewed_at timestamptz,
  decided_at timestamptz,
  -- ID des utilisateurs acteurs
  reviewed_by uuid references auth.users(id) on delete set null,
  decided_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. PIÈCES JOINTES / DOCUMENTS CANDIDATURE
create table if not exists public.application_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  document_type text not null,
  file_name text not null,
  file_size int not null,
  mime_type text not null,
  storage_path text not null, -- Chemin dans bucket school-documents
  uploaded_at timestamptz not null default now(),
  verified boolean not null default false,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz
);

-- 5. HISTORIQUE / AUDIT CANDIDATURES
create table if not exists public.application_events (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  event_type text not null
    check (event_type in ('created', 'draft_saved', 'submitted', 'draft_resumed', 'doc_uploaded', 'doc_removed', 'review_started', 'additional_docs_requested', 'additional_docs_provided', 'accepted', 'rejected', 'withdrawn', 'cancelled', 'converted_to_student', 'updated')),
  actor_id uuid references auth.users(id) on delete set null,
  actor_role text not null check (actor_role in ('candidate', 'admin', 'registrar', 'director', 'dev')),
  old_data jsonb,
  new_data jsonb,
  description text,
  created_at timestamptz not null default now()
);

-- 6. NOTIFICATIONS CANDIDAT
create table if not exists public.candidate_notifications (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  application_id uuid references public.applications(id) on delete cascade,
  notification_type text not null
    check (notification_type in ('application_received', 'application_submitted', 'additional_docs_requested', 'application_accepted', 'application_rejected', 'deadline_approaching', 'decision_made', 'converted_to_student')),
  title text not null,
  message text not null,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- Index
create index if not exists candidates_email_idx on public.candidates (email) where is_active;
create index if not exists admission_programs_school_idx on public.admission_programs (school_id);
create index if not exists admission_programs_program_idx on public.admission_programs (program_id);
create index if not exists admission_programs_academic_year_idx on public.admission_programs (academic_year_id);
create index if not exists admission_programs_published_idx on public.admission_programs (is_published) where is_published;
create index if not exists applications_candidate_idx on public.applications (candidate_id);
create index if not exists applications_school_idx on public.applications (school_id);
create index if not exists applications_status_idx on public.applications (status);
create index if not exists applications_admission_program_idx on public.applications (admission_program_id);

-- Une seule candidature active par candidat et programme (quel que soit son statut actif).
create unique index applications_unique_active_uidx
  on public.applications (candidate_id, admission_program_id)
  where status in ('draft', 'submitted', 'under_review', 'additional_docs_requested');

-- Empêche les références d'admission de traverser les établissements.
create unique index admission_programs_id_school_uidx
  on public.admission_programs (id, school_id);
alter table public.admission_programs
  add constraint admission_programs_program_school_fk
  foreign key (program_id, school_id)
  references public.programs (id, school_id) on delete restrict;
alter table public.admission_programs
  add constraint admission_programs_academic_year_school_fk
  foreign key (academic_year_id, school_id)
  references public.academic_years (id, school_id) on delete restrict;
alter table public.applications
  add constraint applications_admission_program_school_fk
  foreign key (admission_program_id, school_id)
  references public.admission_programs (id, school_id) on delete restrict;
create index if not exists application_documents_application_idx on public.application_documents (application_id);
create index if not exists application_events_application_idx on public.application_events (application_id);
create index if not exists application_events_created_at_idx on public.application_events (created_at desc);
create index if not exists candidate_notifications_candidate_idx on public.candidate_notifications (candidate_id, is_read);
create index if not exists candidate_notifications_candidate_created_idx on public.candidate_notifications (candidate_id, created_at desc);

-- RLS
alter table public.candidates enable row level security;
alter table public.admission_programs enable row level security;
alter table public.applications enable row level security;
alter table public.application_documents enable row level security;
alter table public.application_events enable row level security;
alter table public.candidate_notifications enable row level security;

-- Grants
revoke all on public.candidates, public.admission_programs, public.applications,
  public.application_documents, public.application_events, public.candidate_notifications
from anon, authenticated;

grant select, insert, update on public.candidates to authenticated;
grant select on public.admission_programs to authenticated;
grant select, insert, update on public.applications to authenticated;
grant select, insert, update, delete on public.application_documents to authenticated;
grant select on public.application_events to authenticated;
grant select, update on public.candidate_notifications to authenticated;

grant all on public.candidates, public.admission_programs, public.applications,
  public.application_documents, public.application_events, public.candidate_notifications
to service_role;

-- Policies pour admission_programs (lecture publique pour publiés)
create policy "public read published admission programs" on public.admission_programs
  for select to anon, authenticated
  using (is_published = true
    and (application_opens_at is null or application_opens_at <= now())
    and (application_closes_at is null or application_closes_at >= now()));

create policy "school staff manage admission programs" on public.admission_programs
  for all to authenticated
  using (
    (select private.is_platform_admin())
    or (
      school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar')
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar')
    )
  );

-- Policies pour candidates (compte candidat)
create policy "candidates read own" on public.candidates
  for select to authenticated
  using (id = (select auth.uid()));

create policy "candidates update own profile" on public.candidates
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Création compte candidat (via inscription)
create policy "candidates insert own" on public.candidates
  for insert to authenticated
  with check (id = (select auth.uid()));

-- Policies pour applications
create policy "candidates read own applications" on public.applications
  for select to authenticated
  using (candidate_id = (select auth.uid()));

create policy "candidates create own applications" on public.applications
  for insert to authenticated
  with check (candidate_id = (select auth.uid()));

create policy "candidates update own draft applications" on public.applications
  for update to authenticated
  using (candidate_id = (select auth.uid()) and status = 'draft')
  with check (candidate_id = (select auth.uid()) and status = 'draft');

create policy "school staff read applications" on public.applications
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (
      school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar')
    )
  );

create policy "school staff manage applications" on public.applications
  for all to authenticated
  using (
    (select private.is_platform_admin())
    or (
      school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar')
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      school_id = (select private.current_school_id())
      and (select private.current_school_role()) in ('director','admin','registrar')
    )
  );

-- Policies pour application_documents
create policy "candidates manage own application documents" on public.application_documents
  for all to authenticated
  using (
    application_id in (
      select id from public.applications where candidate_id = (select auth.uid())
    )
  )
  with check (
    application_id in (
      select id from public.applications where candidate_id = (select auth.uid())
    )
  );

create policy "school staff read application documents" on public.application_documents
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.current_school_role()) in ('director','admin','registrar')
    )
  );

create policy "school staff insert application documents" on public.application_documents
  for insert to authenticated
  with check (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.current_school_role()) in ('director','admin','registrar')
    )
  );

create policy "school staff update application documents" on public.application_documents
  for update to authenticated
  using (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.current_school_role()) in ('director','admin','registrar')
    )
  )
  with check (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.current_school_role()) in ('director','admin','registrar')
    )
  );

create policy "school staff delete application documents" on public.application_documents
  for delete to authenticated
  using (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.current_school_role()) in ('director','admin','registrar')
    )
  );

-- Policies pour application_events (audit)
create policy "school staff read application events" on public.application_events
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (
      application_id in (
        select id from public.applications where school_id = (select private.current_school_id())
      )
      and (select private.current_school_role()) in ('director','admin','registrar')
    )
  );

-- Policies pour candidate_notifications
create policy "candidates read own notifications" on public.candidate_notifications
  for select to authenticated
  using (candidate_id = (select auth.uid()));

create policy "candidates mark own notifications read" on public.candidate_notifications
  for update to authenticated
  using (candidate_id = (select auth.uid()))
  with check (candidate_id = (select auth.uid()) and is_read = true);

create policy "system insert candidate notifications" on public.candidate_notifications
  for insert to authenticated
  with check (true); -- Inséré via RPC système

-- Storage bucket pour documents admissions
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('admission-documents', 'admission-documents', false, 10485760,
        array['application/pdf','image/jpeg','image/png','image/webp','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Storage policies pour admission-documents
create policy "candidates upload own admission documents" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'admission-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "candidates read own admission documents" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'admission-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "school staff read admission documents" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'admission-documents'
    and (
      (select private.is_platform_admin())
      or (
        (storage.foldername(name))[1] in (
          select id::text from public.candidates
          where id in (
            select candidate_id from public.applications
            where school_id = (select private.current_school_id())
          )
        )
        and (select private.current_school_role()) in ('director','admin','registrar')
      )
    )
  );

-- Triggers pour updated_at
create or replace function private.set_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_updated_at_candidates on public.candidates;
create trigger set_updated_at_candidates
  before update on public.candidates
  for each row execute function private.set_updated_at();

drop trigger if exists set_updated_at_admission_programs on public.admission_programs;
create trigger set_updated_at_admission_programs
  before update on public.admission_programs
  for each row execute function private.set_updated_at();

drop trigger if exists set_updated_at_applications on public.applications;
create trigger set_updated_at_applications
  before update on public.applications
  for each row execute function private.set_updated_at();

-- Trigger pour audit des candidatures
create or replace function private.audit_application_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb;
  new_row jsonb;
  row_id uuid;
  actor_role text;
  actor_id uuid;
begin
  -- application_events is cascade-deleted with its application; do not try to
  -- insert a child audit row after the parent has already been deleted.
  if tg_op = 'DELETE' then
    return old;
  end if;

  if tg_op = 'INSERT' then
    new_row := to_jsonb(new);
    row_id := (new_row ->> 'id')::uuid;
  elsif tg_op = 'UPDATE' then
    old_row := to_jsonb(old);
    new_row := to_jsonb(new);
    row_id := (new_row ->> 'id')::uuid;
  end if;

  actor_id := (select auth.uid());
  actor_role := coalesce((select private.current_app_role()), 'candidate');

  insert into public.application_events (
    application_id, event_type, actor_id, actor_role,
    old_data, new_data
  ) values (
    row_id,
    case
      when tg_op = 'INSERT' then 'created'
      when tg_op = 'UPDATE' then
        case
          when old.status = 'draft' and new.status = 'submitted' then 'submitted'
          when old.status = 'draft' and new.status = 'draft' then 'draft_saved'
          when old.status = 'submitted' and new.status = 'under_review' then 'review_started'
          when old.status = 'under_review' and new.status = 'additional_docs_requested' then 'additional_docs_requested'
          when old.status = 'additional_docs_requested' and new.status = 'submitted' then 'additional_docs_provided'
          when new.status = 'accepted' then 'accepted'
          when new.status = 'rejected' then 'rejected'
          when new.status = 'withdrawn' then 'withdrawn'
          when new.status = 'cancelled' then 'cancelled'
          else 'updated'
        end
      else 'deleted'
    end,
    actor_id, actor_role, old_row, new_row
  );

  return new;
end;
$$;

revoke all on function private.audit_application_change() from public, anon, authenticated;
drop trigger if exists audit_applications_changes on public.applications;
create trigger audit_applications_changes
  after insert or update or delete on public.applications
  for each row execute function private.audit_application_change();

commit;