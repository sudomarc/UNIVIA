-- UNIVIA local-first — jeton de synchronisation par école (#644).
--
-- Le serveur local d'une école pousse sa projection lecture seule vers
-- l'endpoint d'ingestion avec un jeton propre à l'école/installation.
-- Seul un hash salé est conservé ici ; le jeton en clair n'est montré
-- qu'une fois à l'émission (Super Admin plateforme) et n'est jamais
-- renvoyé. Aucune clé Supabase (anon/service_role/secret) n'est embarquée
-- côté école. Rotation = nouveau jeton + révocation de l'ancien dans la
-- même transaction (RPC ci-dessous) ; révocation immédiate possible.
--
-- À appliquer après 20261231000200_cloud_projection.sql. Aucune mutation
-- Production sans sauvegarde vérifiée, rollback et autorisation dédiée
-- (jeton Supabase expiré au 2026-12-30 : préparation locale uniquement).

create table if not exists public.univia_school_sync_tokens (
  id              uuid primary key default gen_random_uuid(),
  school_id       text not null references public.univia_licence_registry (school_id),
  token_id        text not null unique check (token_id ~ '^[a-f0-9]{16}$'),
  token_salt      text not null check (token_salt ~ '^[a-f0-9]{32}$'),
  token_hash      text not null check (token_hash ~ '^[a-f0-9]{64}$'),
  installation_id text check (installation_id is null or char_length(installation_id) between 1 and 128),
  created_by      uuid,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null,
  last_used_at    timestamptz,
  revoked_at      timestamptz,
  revoked_by      uuid,
  rotation_of     uuid references public.univia_school_sync_tokens (id),
  check (expires_at > created_at),
  check (revoked_at is null or revoked_at >= created_at)
);

create index if not exists univia_school_sync_tokens_school_idx
  on public.univia_school_sync_tokens (school_id, revoked_at, expires_at);

create table if not exists public.univia_sync_token_audit (
  id         uuid primary key default gen_random_uuid(),
  school_id  text not null,
  token_id   text not null,
  action     text not null check (action in ('issued', 'rotated', 'revoked')),
  actor_id   uuid,
  created_at timestamptz not null default now()
);

alter table public.univia_school_sync_tokens enable row level security;
alter table public.univia_sync_token_audit enable row level security;

-- Aucune policy : anon/authenticated n'ont ni lecture ni écriture.
-- Seul le serveur (service_role, côté Next uniquement) y accède.
revoke all on table public.univia_school_sync_tokens from public, anon, authenticated;
revoke all on table public.univia_sync_token_audit from public, anon, authenticated;
grant select, insert, update on table public.univia_school_sync_tokens to service_role;
grant select, insert on table public.univia_sync_token_audit to service_role;

-- Émission/rotation atomique : licence du registre active et non révoquée
-- exigée ; en rotation, les jetons actifs de l'école sont révoqués dans la
-- même transaction que l'insertion du nouveau.
create or replace function public.univia_issue_school_sync_token(
  p_school_id text,
  p_token_id text,
  p_token_salt text,
  p_token_hash text,
  p_installation_id text,
  p_created_by uuid,
  p_expires_at timestamptz,
  p_rotate boolean
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  licence public.univia_licence_registry%rowtype;
  previous_id uuid;
  new_id uuid;
begin
  select * into licence
    from public.univia_licence_registry
   where school_id = p_school_id
   for update;
  if not found then
    raise exception 'licence_registry_missing';
  end if;
  if licence.revoked or licence.expires_at <= now() then
    raise exception 'licence_not_active';
  end if;
  if p_expires_at <= now() or p_expires_at > now() + interval '400 days' then
    raise exception 'token_expiry_invalid';
  end if;

  if p_rotate then
    select id into previous_id
      from public.univia_school_sync_tokens
     where school_id = p_school_id and revoked_at is null
     order by created_at desc
     limit 1;
    update public.univia_school_sync_tokens
       set revoked_at = now(), revoked_by = p_created_by
     where school_id = p_school_id and revoked_at is null;
  end if;

  insert into public.univia_school_sync_tokens
    (school_id, token_id, token_salt, token_hash, installation_id,
     created_by, expires_at, rotation_of)
  values
    (p_school_id, p_token_id, p_token_salt, p_token_hash, p_installation_id,
     p_created_by, p_expires_at, previous_id)
  returning id into new_id;

  insert into public.univia_sync_token_audit (school_id, token_id, action, actor_id)
  values (p_school_id, p_token_id,
          case when p_rotate then 'rotated' else 'issued' end, p_created_by);

  return new_id;
end;
$$;

create or replace function public.univia_revoke_school_sync_token(
  p_school_id text,
  p_token_id text,
  p_actor_id uuid
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  changed integer;
begin
  update public.univia_school_sync_tokens
     set revoked_at = now(), revoked_by = p_actor_id
   where school_id = p_school_id and token_id = p_token_id and revoked_at is null;
  get diagnostics changed = row_count;
  if changed > 0 then
    insert into public.univia_sync_token_audit (school_id, token_id, action, actor_id)
    values (p_school_id, p_token_id, 'revoked', p_actor_id);
  end if;
  return changed > 0;
end;
$$;

revoke all on function public.univia_issue_school_sync_token(text, text, text, text, text, uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function public.univia_revoke_school_sync_token(text, text, uuid) from public, anon, authenticated;
grant execute on function public.univia_issue_school_sync_token(text, text, text, text, text, uuid, timestamptz, boolean) to service_role;
grant execute on function public.univia_revoke_school_sync_token(text, text, uuid) to service_role;

-- Ingestion durcie : bornes, licence active, et refus inter-tenant — un
-- eventId déjà reçu pour une autre école n'est ni réassigné ni accusé.
-- Reste réservée à service_role : l'endpoint Next vérifie d'abord le
-- jeton par école, puis appelle cette RPC côté serveur uniquement.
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
  existing_school text;
begin
  if jsonb_typeof(coalesce(p_events, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_events, '[]'::jsonb)) > 100
     or jsonb_typeof(coalesce(p_projection, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_projection, '[]'::jsonb)) > 5000 then
    raise exception 'ingestion_payload_invalid';
  end if;
  if not exists (
    select 1 from public.univia_licence_registry
     where school_id = p_school_id and not revoked and expires_at > now()
  ) then
    raise exception 'licence_not_active';
  end if;

  for ev in select * from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) loop
    select school_id into existing_school
      from public.univia_cloud_events
     where event_id = (ev->>'eventId')::uuid;
    if found and existing_school <> p_school_id then
      raise exception 'event_school_mismatch';
    end if;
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

revoke all on function public.univia_ingest_events(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.univia_ingest_events(text, jsonb, jsonb) to service_role;
