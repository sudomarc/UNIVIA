-- Repair schema drift: the deployed academic-management migration added
-- timestamps to students and courses but omitted them from classes, although
-- the classes API selects and returns created_at.
begin;

alter table public.classes
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

commit;
