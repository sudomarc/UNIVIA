-- Minimal entitlement tables for the native PostgreSQL Admissions workflow
-- lifecycle job. This is a disposable CI schema, not a production migration.
create table public.school_entitlements (
  school_id uuid primary key references public.schools(id) on delete cascade,
  active_modules text[] not null default '{}'
);

create table public.school_subscriptions (
  school_id uuid primary key references public.schools(id) on delete cascade,
  status text not null,
  current_period_end timestamptz not null
);

grant select on public.school_entitlements, public.school_subscriptions to authenticated;
