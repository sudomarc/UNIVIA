-- UNIVIA — Rapport financier mensuel automatique (instantané idempotent).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).

begin;

create table if not exists public.finance_monthly_reports (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  collected_count integer not null default 0 check (collected_count >= 0),
  collected_amount_gnf bigint not null default 0 check (collected_amount_gnf >= 0),
  pending_count integer not null default 0 check (pending_count >= 0),
  pending_amount_gnf bigint not null default 0 check (pending_amount_gnf >= 0),
  rejected_count integer not null default 0 check (rejected_count >= 0),
  rejected_amount_gnf bigint not null default 0 check (rejected_amount_gnf >= 0),
  digital_collected_count integer not null default 0 check (digital_collected_count >= 0),
  digital_collected_amount_gnf bigint not null default 0 check (digital_collected_amount_gnf >= 0),
  digital_reference_count integer not null default 0 check (digital_reference_count >= 0),
  overdue_count integer not null default 0 check (overdue_count >= 0),
  overdue_amount_gnf bigint not null default 0 check (overdue_amount_gnf >= 0),
  transaction_count integer not null default 0 check (transaction_count >= 0),
  dedupe_key text not null unique
    check (dedupe_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$'),
  generated_at timestamptz not null default now()
);

create unique index if not exists finance_monthly_reports_school_month_idx
  on public.finance_monthly_reports (school_id, month);
create index if not exists finance_monthly_reports_generated_idx
  on public.finance_monthly_reports (school_id, generated_at desc);

create or replace function private.prevent_finance_monthly_report_rewrite()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  raise exception 'finance_monthly_report_immutable';
end;
$$;

drop trigger if exists finance_monthly_report_immutable_guard
  on public.finance_monthly_reports;
create trigger finance_monthly_report_immutable_guard
  before update or delete on public.finance_monthly_reports
  for each row execute function private.prevent_finance_monthly_report_rewrite();

alter table public.finance_monthly_reports enable row level security;
revoke all on public.finance_monthly_reports from anon, authenticated;
grant select on public.finance_monthly_reports to authenticated;
grant select, insert on public.finance_monthly_reports to service_role;

drop policy if exists "school finance reads monthly reports"
  on public.finance_monthly_reports;
create policy "school finance reads monthly reports"
  on public.finance_monthly_reports
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'accountant')
  );

-- Alignement du catalogue applicatif avec la contrainte SQL de l'outbox.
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
    'finance.monthly_report_generated'
  ));

commit;
