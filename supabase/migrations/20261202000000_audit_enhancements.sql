-- UNIVIA — Renforcement du journal d'audit (Issue #164)
-- Additif : enrichit audit_logs avec plus de contexte, actions support, et accès par rôle.

begin;

-- 1. Étendre les types d'actions pour couvrir support plateforme et opérations sensibles
alter table public.audit_logs
  drop constraint if exists audit_logs_action_check,
  add constraint audit_logs_action_check check (action in (
    'INSERT', 'UPDATE', 'DELETE',
    'INVITE', 'ROLE_CHANGE', 'ACCOUNT_DISABLE', 'ACCOUNT_ENABLE', 'PASSWORD_RESET',
    -- Support plateforme
    'SUPPORT_ACCESS_GRANTED', 'SUPPORT_ACCESS_REVOKED', 'SUPPORT_SESSION_START', 'SUPPORT_SESSION_END',
    -- Auth et sécurité
    'LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'SESSION_REFRESH', 'MFA_CHANGE',
    -- Configuration sensible
    'RLS_POLICY_CHANGE', 'MIGRATION_APPLIED', 'BACKUP_CREATED', 'BACKUP_RESTORED', 'FEATURE_FLAG_CHANGE',
    -- Données sensibles
    'PII_EXPORT', 'PII_ACCESSED', 'STUDENT_PHOTO_ACCESSED', 'FINANCIAL_REPORT_EXPORT'
  ));

-- 2. Ajouter colonnes de contexte enrichi
alter table public.audit_logs
  add column if not exists ip_address inet,
  add column if not exists user_agent text,
  add column if not exists request_id uuid,
  add column if not exists correlation_id uuid,
  add column if not exists school_id uuid references public.schools(id) on delete set null;

-- 3. Index pour performance
create index if not exists audit_logs_actor_id_idx on public.audit_logs (actor_id, created_at desc);
create index if not exists audit_logs_entity_idx on public.audit_logs (entity_table, entity_id, created_at desc);
create index if not exists audit_logs_action_idx on public.audit_logs (action, created_at desc);
create index if not exists audit_logs_school_idx on public.audit_logs (school_id, created_at desc) where school_id is not null;
create index if not exists audit_logs_correlation_idx on public.audit_logs (correlation_id) where correlation_id is not null;

-- 4. Mettre à jour la trigger function pour capturer le contexte enrichi
create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb;
  new_row jsonb;
  row_id uuid;
  actor_role text;
  current_school uuid;
begin
  -- Récupérer l'école courante si applicable
  begin
    current_school := (select private.current_school_id());
  exception when others then
    current_school := null;
  end;

  if tg_op = 'INSERT' then
    new_row := to_jsonb(new);
    row_id := (new_row ->> 'id')::uuid;
  elsif tg_op = 'UPDATE' then
    old_row := to_jsonb(old);
    new_row := to_jsonb(new);
    row_id := (new_row ->> 'id')::uuid;
  else
    old_row := to_jsonb(old);
    row_id := (old_row ->> 'id')::uuid;
  end if;

  -- Sanitize student PII
  if tg_table_name = 'students' then
    old_row := old_row - 'code_qr' - 'photo_url' - 'email' - 'telephone';
    new_row := new_row - 'code_qr' - 'photo_url' - 'email' - 'telephone';
  end if;

  actor_role := (select private.current_app_role());

  insert into public.audit_logs (
    actor_id, actor_role, action, entity_table, entity_id,
    old_data, new_data, school_id
  ) values (
    (select auth.uid()), actor_role, tg_op, tg_table_name, row_id,
    old_row, new_row, current_school
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.audit_row_change() from public, anon, authenticated;

-- 5. Fonction pour logger les opérations support manuelles
drop function if exists private.log_support_action(text, text, uuid, text, jsonb, jsonb);

create or replace function private.log_support_action(
  p_actor_id uuid,
  p_actor_role text,
  p_action text,
  p_entity_table text,
  p_entity_id uuid,
  p_reason text,
  p_old_data jsonb default null,
  p_new_data jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_audit_id uuid;
  v_school uuid;
begin
  -- This RPC is service-role-only. The trusted server route supplies the
  -- actor identity after requirePlatformDev has verified the caller.
  if p_actor_id is null or p_actor_role is distinct from 'dev' then
    raise exception 'verified platform actor required'
      using errcode = '42501';
  end if;

  v_school := (select private.current_school_id());

  insert into public.audit_logs (
    actor_id, actor_role, action, entity_table, entity_id,
    old_data, new_data, reason, school_id
  ) values (
    p_actor_id,
    p_actor_role,
    p_action,
    p_entity_table,
    p_entity_id,
    p_old_data,
    p_new_data,
    p_reason,
    v_school
  ) returning id into v_audit_id;

  return v_audit_id;
end;
$$;

revoke all on function private.log_support_action(uuid, text, text, text, uuid, text, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function private.log_support_action(uuid, text, text, text, uuid, text, jsonb, jsonb)
  to service_role;

-- 6. Fonction pour logger les événements d'authentification
create or replace function private.log_auth_event(
  p_action text,
  p_user_id uuid,
  p_reason text default null,
  p_ip inet default null,
  p_user_agent text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_logs (
    actor_id, actor_role, action, entity_table, entity_id,
    reason, ip_address, user_agent
  ) values (
    p_user_id,
    (select private.current_app_role()),
    p_action,
    'auth.users',
    p_user_id,
    p_reason,
    p_ip,
    p_user_agent
  );
end;
$$;

revoke all on function private.log_auth_event(text, uuid, text, inet, text)
  from public, anon, authenticated;
grant execute on function private.log_auth_event(text, uuid, text, inet, text)
  to service_role;

-- 7. Mettre à jour les policies RLS pour audit_logs
-- Supprimer l'ancienne policy
drop policy if exists "operational roles can read activity summary" on public.audit_logs;
drop policy if exists "school scoped activity summary" on public.audit_logs;
drop policy if exists "school leadership read audit" on public.audit_logs;

-- 7. RLS : un seul prédicat tenant pour les rôles scolaires.
-- Le rôle plateforme DEV ne reçoit aucun accès direct aux journaux scolaires.
drop policy if exists "dev full audit access" on public.audit_logs;
drop policy if exists "school leadership full audit" on public.audit_logs;
create policy "school roles audit summary" on public.audit_logs
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'accountant', 'registrar', 'teacher')
  );

-- 8. Column-level security : les utilisateurs scolaires ne voient que les
-- colonnes de synthèse. Les snapshots et métadonnées techniques sont réservés
-- au service role. Une policy RLS ne remplace pas les privilèges SQL.
alter table public.audit_logs enable row level security;
revoke select on public.audit_logs from public, anon, authenticated;
revoke select (old_data, new_data, ip_address, user_agent, correlation_id)
  on public.audit_logs from public, anon, authenticated;
grant select (
  id, actor_id, actor_role, action, entity_table, entity_id, reason, school_id, created_at
) on public.audit_logs to authenticated;
grant select on public.audit_logs to service_role;
-- DEV accès via policy "dev full audit access" qui ne filtre pas les colonnes

commit;