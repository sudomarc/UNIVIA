-- Rooms for smart timetable (additive, autorisation explicite Patrick 2026-12-23).
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name text not null,
  capacity integer,
  location text,
  is_demo boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rooms_name_not_blank check (char_length(trim(name)) > 0),
  constraint rooms_capacity_positive check (capacity is null or capacity > 0)
);

create unique index if not exists rooms_school_name_active_uidx
  on public.rooms (school_id, lower(trim(name)))
  where archived_at is null;

create index if not exists rooms_school_active_idx
  on public.rooms (school_id, is_demo)
  where archived_at is null;

alter table public.rooms enable row level security;

-- Accès tenant : lecture/écriture réservées aux rôles académiques de
-- l'établissement (director, admin, registrar), alignées sur les
-- capacités academic_read/academic_write de l'API. Étudiant et parent
-- n'ont aucun accès direct (lecture seule via les écrans de consultation).
drop policy if exists "rooms read academic" on public.rooms;
create policy "rooms read academic"
  on public.rooms
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'registrar')
  );

drop policy if exists "rooms insert academic" on public.rooms;
create policy "rooms insert academic"
  on public.rooms
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'registrar')
  );

drop policy if exists "rooms update academic" on public.rooms;
create policy "rooms update academic"
  on public.rooms
  for update to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'registrar')
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'registrar')
  );
