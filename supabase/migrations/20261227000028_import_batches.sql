-- UNIVIA — Lots d'import contrôlés, mappings externes et journal (#438).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Chaque lot a un identifiant, une clé d'idempotence par tenant et un
-- rapport ; les écritures sont traçables au lot et à l'acteur. Aucun
-- import de données clients pendant le développement.

begin;

create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  domain text not null check (domain in (
    'students', 'staff', 'programs', 'groups', 'courses', 'enrollments'
  )),
  template_version integer not null check (template_version >= 1),
  idempotency_key text not null
    check (idempotency_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$'),
  mode text not null check (mode in ('dry_run', 'execute')),
  status text not null default 'planned'
    check (status in ('planned', 'running', 'completed', 'failed')),
  counts jsonb not null default '{}'::jsonb
    check (jsonb_typeof(counts) = 'object'),
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, idempotency_key)
);

create table if not exists public.import_external_mappings (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  domain text not null check (domain in (
    'students', 'staff', 'programs', 'groups', 'courses', 'enrollments'
  )),
  external_id text not null
    check (external_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  internal_id uuid not null,
  import_batch_id uuid
    references public.import_batches(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (school_id, domain, external_id)
);

create table if not exists public.import_row_journal (
  id uuid primary key default gen_random_uuid(),
  import_batch_id uuid not null
    references public.import_batches(id) on delete restrict,
  row_no integer not null check (row_no >= 1),
  external_id text
    check (external_id is null
      or external_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  action text not null
    check (action in ('create', 'skip_existing', 'conflict', 'error')),
  error_code text
    check (error_code is null
      or length(btrim(error_code)) between 1 and 160),
  created_at timestamptz not null default now(),
  unique (import_batch_id, row_no)
);

create index if not exists import_batches_school_idx
  on public.import_batches (school_id, created_at desc);
create index if not exists import_external_mappings_lookup_idx
  on public.import_external_mappings (school_id, domain, external_id);
create index if not exists import_row_journal_batch_idx
  on public.import_row_journal (import_batch_id, action);

alter table public.import_batches enable row level security;
alter table public.import_external_mappings enable row level security;
alter table public.import_row_journal enable row level security;
revoke all on public.import_batches, public.import_external_mappings,
  public.import_row_journal from anon, authenticated;
grant all on public.import_batches, public.import_external_mappings
  to service_role;
-- Journal de lignes append-only : ni modification ni suppression.
grant select, insert on public.import_row_journal to service_role;

commit;
