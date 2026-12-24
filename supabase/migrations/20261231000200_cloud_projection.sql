-- UNIVIA Windows local-first — projection cloud LECTURE SEULE (étudiants/parents)
-- Migration 20261231000200, autorisation Patrick 2026-12-23.
-- Durcie avant Production : aucune lecture publique de la projection
-- (notes/soldes d'élèves) et RPC réservée à service_role tant que le
-- jeton par école n'existe pas. La consultation famille passera par
-- une route serveur authentifiée, jamais par un select anon.
--
-- Principe : l'école (serveur local) envoie ses événements une fois par jour via
-- la RPC univia_ingest_events. Le cloud ne réécrit JAMAIS les données de l'école :
-- il stocke les événements (dédupliqués par UUID) et une projection consultable.

create table if not exists public.univia_cloud_events (
  event_id    uuid primary key,
  school_id   text not null,
  type        text not null,
  payload     jsonb not null,
  created_at  timestamptz not null,
  received_at timestamptz not null default now()
);

create table if not exists public.univia_projection_students (
  school_id   text not null,
  student_id  text not null,
  name        text not null,
  class_name  text not null,
  fees_due    bigint not null,
  fees_paid   bigint not null,
  balance_due bigint not null,
  grades      jsonb not null default '[]'::jsonb,
  updated_at  timestamptz not null default now(),
  primary key (school_id, student_id)
);

create table if not exists public.univia_licence_registry (
  school_id       text primary key,
  school_name     text not null,
  expires_at      timestamptz not null,
  installation_id text,
  last_sync_at    timestamptz,
  revoked         boolean not null default false
);

alter table public.univia_cloud_events enable row level security;
alter table public.univia_projection_students enable row level security;
alter table public.univia_licence_registry enable row level security;

-- Aucune policy de lecture directe : RLS sans policy = accès refusé
-- pour anon/authenticated. Lecture famille via route serveur seulement.

-- Ingestion idempotente : relancer une sync interrompue ne crée aucun doublon
-- (ON CONFLICT DO NOTHING sur l'UUID d'événement) et renvoie les accusés.
create or replace function public.univia_ingest_events(
  p_school_id text,
  p_events jsonb,
  p_projection jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  accepted uuid[] := '{}';
  ev jsonb;
  st jsonb;
begin
  for ev in select * from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) loop
    insert into public.univia_cloud_events (event_id, school_id, type, payload, created_at)
    values ((ev->>'eventId')::uuid, p_school_id, ev->>'type', ev->'payload',
            (ev->>'createdAt')::timestamptz)
    on conflict (event_id) do nothing;
    accepted := array_append(accepted, (ev->>'eventId')::uuid);
  end loop;

  for st in select * from jsonb_array_elements(coalesce(p_projection, '[]'::jsonb)) loop
    insert into public.univia_projection_students
      (school_id, student_id, name, class_name, fees_due, fees_paid, balance_due, grades, updated_at)
    values (p_school_id, st->>'studentId', st->>'name', st->>'className',
            (st->>'feesDue')::bigint, (st->>'feesPaid')::bigint, (st->>'balanceDue')::bigint,
            coalesce(st->'grades', '[]'::jsonb), now())
    on conflict (school_id, student_id) do update
      set name = excluded.name, class_name = excluded.class_name,
          fees_due = excluded.fees_due, fees_paid = excluded.fees_paid,
          balance_due = excluded.balance_due, grades = excluded.grades,
          updated_at = now();
  end loop;

  update public.univia_licence_registry
     set last_sync_at = now()
   where school_id = p_school_id;

  return jsonb_build_object('accepted', to_jsonb(accepted));
end;
$$;

revoke all on function public.univia_ingest_events(text, jsonb, jsonb) from public;
grant execute on function public.univia_ingest_events(text, jsonb, jsonb) to service_role;
-- Avant ouverture aux écoles : jeton par école vérifié dans la RPC
-- (hash dans univia_licence_registry), puis grant au rôle d'ingestion dédié.
