-- Registre support tenant-aware, auditabilité et transitions minimales.
-- Aucune donnée ou opération distante n'est réalisée par ce fichier.
begin;

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  reference text not null,
  requester_id uuid not null references auth.users(id) on delete restrict,
  owner_id uuid references auth.users(id) on delete set null,
  category text not null check (category in (
    'technique','produit','securite','donnees_personnelles','finance'
  )),
  priority text not null check (priority in ('P0','P1','P2','P3')),
  status text not null default 'nouveau'
    check (status in (
      'nouveau','triage','affecte','en_cours','attente_client',
      'resolu','ferme','annule'
    )),
  subject text not null check (length(btrim(subject)) between 3 and 160),
  description text not null check (length(btrim(description)) between 3 and 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  closed_at timestamptz,
  unique (school_id, reference)
);

create table if not exists public.support_ticket_events (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete restrict,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in (
    'CREATED','ASSIGNED','STATUS_CHANGED','COMMENTED','ESCALATED','CLOSED'
  )),
  from_status text,
  to_status text,
  message text,
  request_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.support_incidents (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  reference text not null,
  ticket_id uuid references public.support_tickets(id) on delete set null,
  owner_id uuid references auth.users(id) on delete set null,
  severity text not null check (severity in ('SEV-1','SEV-2','SEV-3','SEV-4')),
  status text not null default 'detecte'
    check (status in (
      'detecte','confirme','contenu','en_recuperation','resolu','cloture'
    )),
  summary text not null check (length(btrim(summary)) between 3 and 500),
  impact text,
  detected_at timestamptz not null,
  confirmed_at timestamptz,
  contained_at timestamptz,
  recovered_at timestamptz,
  resolved_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, reference)
);

create table if not exists public.support_incident_events (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.support_incidents(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete restrict,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in (
    'DETECTED','CONFIRMED','CONTAINED','RECOVERY_STARTED','RESOLVED','CLOSED',
    'COMMUNICATION','POST_MORTEM'
  )),
  from_status text,
  to_status text,
  message text,
  evidence_reference text,
  request_id uuid,
  created_at timestamptz not null default now()
);

alter table public.support_tickets enable row level security;
alter table public.support_ticket_events enable row level security;
alter table public.support_incidents enable row level security;
alter table public.support_incident_events enable row level security;

revoke all on public.support_tickets, public.support_ticket_events,
  public.support_incidents, public.support_incident_events
  from public, anon, authenticated;

grant select, insert, update on public.support_tickets,
  public.support_ticket_events, public.support_incidents,
  public.support_incident_events to authenticated;

grant all on public.support_tickets, public.support_ticket_events,
  public.support_incidents, public.support_incident_events
  to service_role;

create policy "school staff read own tickets" on public.support_tickets
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (
      requester_id = auth.uid()
      or (select private.current_school_role()) in ('director','admin','registrar')
      or (
        category = 'finance'
        and (select private.current_school_role()) = 'accountant'
      )
    )
  );

create policy "school staff create own tickets" on public.support_tickets
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and requester_id = auth.uid()
  );

create policy "school managers update tickets" on public.support_tickets
  for update to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director','admin')
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director','admin')
  );

create policy "ticket event tenant read" on public.support_ticket_events
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and exists (
      select 1
      from public.support_tickets t
      where t.id = support_ticket_events.ticket_id
        and t.school_id = (select private.current_school_id())
        and (
          t.requester_id = auth.uid()
          or (select private.current_school_role()) in ('director','admin','registrar')
          or (
            t.category = 'finance'
            and (select private.current_school_role()) = 'accountant'
          )
        )
    )
  );

create policy "ticket event server actor insert" on public.support_ticket_events
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and actor_id = auth.uid()
  );

create policy "school managers incident read" on public.support_incidents
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director','admin')
  );

create policy "school managers incident insert" on public.support_incidents
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director','admin')
  );

create policy "school managers incident update" on public.support_incidents
  for update to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director','admin')
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director','admin')
  );

create policy "incident event tenant read" on public.support_incident_events
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director','admin')
  );

create policy "incident event tenant insert" on public.support_incident_events
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director','admin')
    and actor_id = auth.uid()
  );

create or replace function private.validate_support_ticket_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'nouveau' then
    if new.status not in ('triage','annule') then
      raise exception 'invalid ticket transition';
    end if;
  elsif old.status = 'triage' then
    if new.status not in ('affecte','annule') then
      raise exception 'invalid ticket transition';
    end if;
  elsif old.status = 'affecte' then
    if new.status not in ('en_cours','attente_client','annule') then
      raise exception 'invalid ticket transition';
    end if;
  elsif old.status = 'en_cours' then
    if new.status not in ('attente_client','resolu','annule') then
      raise exception 'invalid ticket transition';
    end if;
  elsif old.status = 'attente_client' then
    if new.status not in ('en_cours','resolu','annule') then
      raise exception 'invalid ticket transition';
    end if;
  elsif old.status = 'resolu' then
    if new.status not in ('ferme','en_cours') then
      raise exception 'invalid ticket transition';
    end if;
  elsif old.status = 'ferme' then
    if new.status <> 'en_cours' then
      raise exception 'invalid ticket transition';
    end if;
  else
    raise exception 'invalid ticket transition';
  end if;

  if new.school_id <> old.school_id then
    raise exception 'ticket tenant cannot change';
  end if;
  if new.requester_id <> old.requester_id then
    raise exception 'ticket requester cannot change';
  end if;
  return new;
end;
$$;

revoke all on function private.validate_support_ticket_transition()
  from public, anon, authenticated;
drop trigger if exists validate_support_ticket_transition on public.support_tickets;
create trigger validate_support_ticket_transition
  before update on public.support_tickets
  for each row execute function private.validate_support_ticket_transition();

create or replace function private.validate_support_incident_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (old.status = 'detecte' and new.status <> 'confirme')
    or (old.status = 'confirme' and new.status <> 'contenu')
    or (old.status = 'contenu' and new.status <> 'en_recuperation')
    or (old.status = 'en_recuperation' and new.status <> 'resolu')
    or (old.status = 'resolu' and new.status <> 'cloture')
    or (old.status = 'cloture')
  then
    raise exception 'invalid incident transition';
  end if;
  if new.school_id <> old.school_id then
    raise exception 'incident tenant cannot change';
  end if;
  return new;
end;
$$;

revoke all on function private.validate_support_incident_transition()
  from public, anon, authenticated;
drop trigger if exists validate_support_incident_transition on public.support_incidents;
create trigger validate_support_incident_transition
  before update on public.support_incidents
  for each row execute function private.validate_support_incident_transition();

create index if not exists support_tickets_school_status_idx
  on public.support_tickets(school_id,status,created_at desc);
create index if not exists support_ticket_events_ticket_idx
  on public.support_ticket_events(ticket_id,created_at);
create index if not exists support_incidents_school_status_idx
  on public.support_incidents(school_id,status,detected_at desc);
create index if not exists support_incident_events_incident_idx
  on public.support_incident_events(incident_id,created_at);

commit;
