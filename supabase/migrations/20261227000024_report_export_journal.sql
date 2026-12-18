-- UNIVIA — Journal des exports de reporting (#434).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Chaque export est journalisé (acteur, rôle, KPI, période, filtres,
-- empreinte de périmètre) en append-only : les périodes clôturées
-- restent reproductibles et rapprochables des dashboards.

begin;

create table if not exists public.report_export_journal (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_role text not null check (actor_role in (
    'director', 'admin', 'registrar', 'accountant', 'admissions'
  )),
  kpi_codes text[] not null
    check (array_length(kpi_codes, 1) between 1 and 20),
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  format text not null check (format in ('csv', 'pdf')),
  filters jsonb not null default '{}'::jsonb
    check (jsonb_typeof(filters) = 'object'),
  scope_fingerprint text not null
    check (scope_fingerprint ~ '^[0-9a-f]{8}$'),
  row_count integer check (row_count is null or row_count >= 0),
  created_at timestamptz not null default now()
);

create index if not exists report_export_journal_school_idx
  on public.report_export_journal (school_id, created_at desc);
create index if not exists report_export_journal_fingerprint_idx
  on public.report_export_journal (school_id, scope_fingerprint);

alter table public.report_export_journal enable row level security;
revoke all on public.report_export_journal from anon, authenticated;
-- Journal append-only : ni modification ni suppression.
grant select, insert on public.report_export_journal to service_role;

commit;
