-- UNIVIA — Rapport mensuel de présence pour les parents/tuteurs (#578).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Snapshot immuable par établissement / parent / étudiant / mois. Le
-- portail reste dormant : aucune lecture sans lien actif validé,
-- consentement accordé et périmètre `presence`. Aucune notification sortante
-- réelle : l'événement est journalisé dans l'outbox, l'e-mail reste
-- supprimé.

begin;

create table if not exists public.guardian_monthly_attendance_reports (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  guardian_user_id uuid not null
    references auth.users(id) on delete restrict,
  month text not null
    check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  present_count integer not null default 0 check (present_count >= 0),
  absent_count integer not null default 0 check (absent_count >= 0),
  late_count integer not null default 0 check (late_count >= 0),
  total_count integer not null default 0 check (total_count >= 0),
  dedupe_key text not null unique
    check (dedupe_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$'),
  generated_at timestamptz not null default now(),
  check (present_count + absent_count + late_count = total_count)
);

create unique index if not exists guardian_monthly_report_scope_idx
  on public.guardian_monthly_attendance_reports
  (school_id, guardian_user_id, student_id, month);
create index if not exists guardian_monthly_report_guardian_month_idx
  on public.guardian_monthly_attendance_reports
  (school_id, guardian_user_id, month);
create index if not exists guardian_monthly_report_student_month_idx
  on public.guardian_monthly_attendance_reports
  (school_id, student_id, month);

create or replace function private.check_guardian_monthly_report_access()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from public.students s
    where s.id = new.student_id and s.school_id = new.school_id
  ) then
    raise exception 'guardian_monthly_report_tenant_mismatch';
  end if;
  if not exists (
    select 1 from public.guardian_links gl
    where gl.school_id = new.school_id
      and gl.student_id = new.student_id
      and gl.guardian_user_id = new.guardian_user_id
      and gl.status = 'active'
      and gl.consent_status = 'granted'
      and gl.validated_by is not null
      and 'presence' = any(gl.allowed_scopes)
  ) then
    raise exception 'guardian_monthly_report_not_allowed';
  end if;
  return new;
end;
$$;

drop trigger if exists guardian_monthly_report_access_guard
  on public.guardian_monthly_attendance_reports;
create trigger guardian_monthly_report_access_guard
  before insert on public.guardian_monthly_attendance_reports
  for each row execute function private.check_guardian_monthly_report_access();

create or replace function private.prevent_guardian_monthly_report_rewrite()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  raise exception 'guardian_monthly_report_immutable';
end;
$$;

drop trigger if exists guardian_monthly_report_immutable_guard
  on public.guardian_monthly_attendance_reports;
create trigger guardian_monthly_report_immutable_guard
  before update or delete on public.guardian_monthly_attendance_reports
  for each row execute function private.prevent_guardian_monthly_report_rewrite();

alter table public.guardian_monthly_attendance_reports enable row level security;
revoke all on public.guardian_monthly_attendance_reports from anon, authenticated;
grant select on public.guardian_monthly_attendance_reports to authenticated;
grant select, insert on public.guardian_monthly_attendance_reports to service_role;

-- Lecture de ses propres snapshots uniquement, avec le même garde-fou
-- que le portail : aucun croisement de tenant, aucun accès sans consentement.
drop policy if exists "guardian reads own monthly attendance reports"
  on public.guardian_monthly_attendance_reports;
create policy "guardian reads own monthly attendance reports"
  on public.guardian_monthly_attendance_reports
  for select to authenticated
  using (
    guardian_user_id = (select auth.uid())
    and exists (
      select 1 from public.guardian_links gl
      where gl.school_id = guardian_monthly_attendance_reports.school_id
        and gl.student_id = guardian_monthly_attendance_reports.student_id
        and gl.guardian_user_id = guardian_monthly_attendance_reports.guardian_user_id
        and gl.status = 'active'
        and gl.consent_status = 'granted'
        and gl.validated_by is not null
        and 'presence' = any(gl.allowed_scopes)
    )
  );

-- Le catalogue applicatoire contient déjà ces événements ; la contrainte
-- SQL historique (#221) doit rester alignée pour ne pas rejeter l'outbox.
alter table public.notification_outbox
  drop constraint if exists notification_outbox_event_code_check;
alter table public.notification_outbox
  add constraint notification_outbox_event_code_check
  check (event_code in (
    'candidate.application_submitted', 'candidate.documents_requested',
    'candidate.deadline_reminder', 'candidate.decision_published',
    'candidate.stage_changed', 'enrollment.validated',
    'grade.results_published', 'payment.validated', 'payment.overdue_alert',
    'action_request.decided', 'schedule.changed',
    'guardian.monthly_attendance_report',
    'finance.monthly_report_generated'
  ));

commit;
