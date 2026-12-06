-- Minimal synthetic finance tables layered on the isolated notification fixture.
-- This job runs on an ephemeral PostgreSQL 17 database only.
create table public.students (
  id uuid primary key,
  school_id uuid not null references public.schools(id)
);
create table public.fees (
  id uuid primary key,
  school_id uuid not null references public.schools(id)
);
create table public.payments (
  id uuid primary key,
  school_id uuid not null references public.schools(id)
);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000004')
on conflict do nothing;

insert into public.school_memberships (user_id, school_id, status, role)
values (
  '00000000-0000-0000-0000-000000000004',
  '10000000-0000-0000-0000-000000000001',
  'active',
  'accountant'
);

insert into public.notification_templates (
  code, name, description, category, subject_template, body_template,
  default_channels, default_priority, required_variables, is_active
) values (
  'finance.overdue.accountant',
  'Échéances en retard',
  'Synthèse quotidienne des échéances financières impayées',
  'finance',
  'Échéances en retard',
  'Des obligations financières nécessitent un suivi.',
  '{in_app}',
  'normal',
  '[]'::jsonb,
  true
)
on conflict (code) do update
set is_active = true;
