-- UNIVIA — Annonces école publiées par la Direction (#534).
-- Migration additive. NON appliquée en Production : autorisation
-- explicite, sauvegarde vérifiée et revue humaine requises (#130),
-- notée au runbook section 9.

begin;

create table if not exists public.school_announcements (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  title text not null check (length(btrim(title)) between 3 and 160),
  body text not null check (length(btrim(body)) between 3 and 2000),
  audience text not null default 'school'
    check (audience in ('school', 'students', 'teachers', 'staff')),
  status text not null default 'published'
    check (status in ('published', 'archived')),
  published_by uuid references auth.users(id) on delete set null,
  published_at timestamptz not null default now(),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  check (status <> 'archived' or archived_at is not null)
);

create index if not exists school_announcements_school_idx
  on public.school_announcements (school_id, status, published_at desc);

alter table public.school_announcements enable row level security;
revoke all on public.school_announcements from anon, authenticated;
grant select, insert, update on public.school_announcements to authenticated;
grant all on public.school_announcements to service_role;

drop policy if exists "school announcements read tenant" on public.school_announcements;
create policy "school announcements read tenant"
  on public.school_announcements
  for select to authenticated
  using (school_id = (select private.current_school_id()));

drop policy if exists "school announcements publish director" on public.school_announcements;
create policy "school announcements publish director"
  on public.school_announcements
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin')
    and published_by = (select auth.uid())
  );

drop policy if exists "school announcements archive director" on public.school_announcements;
create policy "school announcements archive director"
  on public.school_announcements
  for update to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin')
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin')
  );

commit;
