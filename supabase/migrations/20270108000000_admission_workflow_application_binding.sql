-- UNIVIA — attachement immuable des versions Admissions et garde des transitions (#670).
-- Migration additive; NON appliquée en Production. Les anciens dossiers gardent
-- workflow_version_id NULL et conservent leurs contrôles Admissions actuels.

begin;

-- Une seule version publiée peut être active par établissement. Les anciennes
-- candidatures conservent leur FK vers le snapshot choisi à leur création.
alter table public.admission_workflows
  add column if not exists active_version_id uuid;

alter table public.admission_workflow_versions
  add constraint admission_workflow_versions_id_school_uidx unique (id, school_id);

alter table public.admission_workflows
  add constraint admission_workflows_active_version_fk
  foreign key (active_version_id, id, school_id)
  references public.admission_workflow_versions (id, workflow_id, school_id)
  on delete restrict;

create unique index if not exists admission_workflows_one_active_per_school_uidx
  on public.admission_workflows (school_id)
  where active_version_id is not null;

alter table public.applications
  add column if not exists workflow_version_id uuid;

alter table public.applications
  add constraint applications_workflow_version_school_fk
  foreign key (workflow_version_id, school_id)
  references public.admission_workflow_versions (id, school_id)
  on delete restrict;

create index if not exists applications_workflow_version_idx
  on public.applications (school_id, workflow_version_id)
  where workflow_version_id is not null;

-- Version choisie au moment de la création, jamais au moment d'une transition.
-- Un dossier préexistant ou créé avant activation reste explicitement legacy.
create or replace function private.bind_admission_workflow_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    select w.active_version_id
      into new.workflow_version_id
    from public.admission_workflows w
    where w.school_id = new.school_id
      and w.active_version_id is not null;
    return new;
  end if;

  if new.workflow_version_id is distinct from old.workflow_version_id then
    raise exception 'application workflow version is immutable'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.bind_admission_workflow_version()
  from public, anon, authenticated;

drop trigger if exists applications_bind_admission_workflow_version
  on public.applications;
create trigger applications_bind_admission_workflow_version
before insert or update of workflow_version_id on public.applications
for each row execute function private.bind_admission_workflow_version();

-- Évalue uniquement les opérateurs déclaratifs du moteur. Toute forme
-- inconnue, chemin invalide ou comparaison de type incompatible échoue fermée.
create or replace function private.admission_workflow_condition_matches(
  p_condition jsonb,
  p_context jsonb
)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_path text;
  v_parts text[];
  v_segment text;
  v_actual jsonb := coalesce(p_context, '{}'::jsonb);
  v_value jsonb;
  v_allowed jsonb;
  v_found boolean := true;
  v_actual_number numeric;
  v_expected_number numeric;
begin
  if p_condition is null or jsonb_typeof(p_condition) <> 'object' then
    return false;
  end if;
  if p_condition ->> 'operator' = 'exists' then
    if p_condition ? 'value' then return false; end if;
  elsif not (p_condition ? 'value') then
    return false;
  end if;

  v_path := p_condition ->> 'path';
  if v_path is null then return false; end if;
  v_parts := string_to_array(v_path, '.');
  if cardinality(v_parts) < 1 or cardinality(v_parts) > 8 then
    return false;
  end if;

  foreach v_segment in array v_parts loop
    if v_segment !~ '^[A-Za-z][A-Za-z0-9_]{0,63}$'
       or v_segment in ('__proto__', 'prototype', 'constructor') then
      return false;
    end if;
    if jsonb_typeof(v_actual) <> 'object' or not (v_actual ? v_segment) then
      v_found := false;
      exit;
    end if;
    v_actual := v_actual -> v_segment;
  end loop;

  if p_condition ->> 'operator' = 'exists' then
    return v_found;
  end if;
  if not v_found then return false; end if;

  v_value := p_condition -> 'value';
  case p_condition ->> 'operator'
    when 'equals' then return v_actual = v_value;
    when 'not_equals' then return v_actual <> v_value;
    when 'in' then
      if jsonb_typeof(v_value) <> 'array' then return false; end if;
      for v_allowed in select value from jsonb_array_elements(v_value) loop
        if v_actual = v_allowed then return true; end if;
      end loop;
      return false;
    when 'greater_than', 'greater_than_or_equal', 'less_than', 'less_than_or_equal' then
      if jsonb_typeof(v_actual) <> 'number' or jsonb_typeof(v_value) <> 'number' then
        return false;
      end if;
      begin
        v_actual_number := (v_actual #>> '{}')::numeric;
        v_expected_number := (v_value #>> '{}')::numeric;
      exception when others then
        return false;
      end;
      if p_condition ->> 'operator' = 'greater_than' then
        return v_actual_number > v_expected_number;
      elsif p_condition ->> 'operator' = 'greater_than_or_equal' then
        return v_actual_number >= v_expected_number;
      elsif p_condition ->> 'operator' = 'less_than' then
        return v_actual_number < v_expected_number;
      end if;
      return v_actual_number <= v_expected_number;
    else
      return false;
  end case;
end;
$$;

revoke all on function private.admission_workflow_condition_matches(jsonb, jsonb)
  from public, anon, authenticated;

-- En supplément aux garde-fous Admissions historiques : un dossier lié à une
-- version ne peut suivre qu'une transition unique de cette version. Le rôle
-- conserve les autorités existantes : décision Direction seule, conversion
-- Scolarité, instruction Admissions/Direction/Admin, actions candidat limitées.
create or replace function private.enforce_admission_workflow_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_definition jsonb;
  v_transition jsonb;
  v_candidate jsonb;
  v_transition_count integer := 0;
  v_role text;
  v_permission text;
  v_reason text;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;

  v_role := coalesce(
    (select private.current_school_role()),
    case when new.candidate_id = auth.uid() then 'candidate' else 'unknown' end
  );
  if v_role <> 'candidate'
     and (
       not exists (
         select 1 from public.school_entitlements e
         where e.school_id = old.school_id
           and e.active_modules @> array['admissions']::text[]
       )
       or not exists (
         select 1 from public.school_subscriptions s
         where s.school_id = old.school_id
           and s.status = 'active'
           and s.current_period_end > now()
       )
     ) then
    raise exception 'admissions entitlement required'
      using errcode = '42501';
  end if;

  if old.workflow_version_id is null then
    return new;
  end if;

  if auth.uid() is null then
    raise exception 'authenticated actor required for workflow transition'
      using errcode = '42501';
  end if;

  select v.definition
    into v_definition
  from public.admission_workflow_versions v
  where v.id = old.workflow_version_id
    and v.school_id = old.school_id;
  if not found or jsonb_typeof(v_definition -> 'transitions') <> 'array' then
    raise exception 'published admission workflow version unavailable'
      using errcode = '22023';
  end if;

  for v_candidate in
    select value
    from jsonb_array_elements(v_definition -> 'transitions')
  loop
    if v_candidate ->> 'from' = old.status
       and v_candidate ->> 'to' = new.status then
      v_transition_count := v_transition_count + 1;
      v_transition := v_candidate;
    end if;
  end loop;
  if v_transition_count <> 1 then
    raise exception 'workflow transition missing or ambiguous'
      using errcode = '22023';
  end if;

  v_permission := v_transition ->> 'requiredPermission';
  if not (
    (v_permission = 'admissions.write' and v_role in ('director', 'admin', 'admissions'))
    or (v_permission = 'admissions.decide' and v_role = 'director')
    or (v_permission = 'scolarite.convert' and v_role = 'registrar')
    or (v_permission = 'candidate.submit' and v_role = 'candidate')
    or (v_permission = 'candidate.withdraw' and v_role = 'candidate')
  ) then
    if new.status in ('accepted', 'rejected') and v_role <> 'director' then
      raise exception 'only the institutional authority may decide'
        using errcode = '42501';
    end if;
    raise exception 'workflow permission required'
      using errcode = '42501';
  end if;

  if v_transition ->> 'reasonRequired' = 'true' then
    v_reason := nullif(btrim(coalesce(
      nullif(current_setting('univia.admission_reason', true), ''),
      new.decision_reason,
      ''
    )), '');
    if v_reason is null or length(v_reason) < 5 or length(v_reason) > 1000 then
      raise exception 'workflow transition reason required'
        using errcode = '22023';
    end if;
  end if;

  if v_transition ? 'condition'
     and not private.admission_workflow_condition_matches(
       v_transition -> 'condition',
       coalesce(new.form_data, '{}'::jsonb)
     ) then
    raise exception 'workflow transition condition not satisfied'
      using errcode = '22023';
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_admission_workflow_transition()
  from public, anon, authenticated;

drop trigger if exists applications_enforce_admission_workflow_transition
  on public.applications;
create trigger applications_enforce_admission_workflow_transition
before update of status on public.applications
for each row execute function private.enforce_admission_workflow_transition();

-- Activation is a separate, serialized, authenticated operation. A publish
-- alone never changes which version new applications inherit. Do not expose
-- the active pointer as a directly writable PostgREST column.
revoke insert, update on public.admission_workflows from authenticated;
grant insert (school_id, workflow_key, draft_definition, draft_updated_by)
  on public.admission_workflows to authenticated;
grant update (draft_definition, draft_updated_by, updated_at)
  on public.admission_workflows to authenticated;

create or replace function public.activate_admission_workflow(
  p_workflow_id uuid,
  p_version_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_school_id uuid := (select private.current_school_id());
  v_role text := (select private.current_school_role());
  v_version integer;
begin
  if auth.uid() is null or v_school_id is null then
    raise exception 'authenticated school membership required'
      using errcode = '42501';
  end if;
  if v_role not in ('director', 'admin', 'admissions') then
    raise exception 'admissions permission required'
      using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.school_entitlements e
    where e.school_id = v_school_id
      and e.active_modules @> array['admissions']::text[]
  ) or not exists (
    select 1 from public.school_subscriptions s
    where s.school_id = v_school_id
      and s.status = 'active'
      and s.current_period_end > now()
  ) then
    raise exception 'admissions entitlement required'
      using errcode = '42501';
  end if;

  -- Serialize activations within one school before clearing the previous pointer.
  perform 1 from public.schools s where s.id = v_school_id for update;
  if not found then
    raise exception 'school not found' using errcode = 'P0002';
  end if;

  select v.version into v_version
  from public.admission_workflow_versions v
  where v.id = p_version_id
    and v.workflow_id = p_workflow_id
    and v.school_id = v_school_id;
  if not found then
    raise exception 'published workflow version not found'
      using errcode = 'P0002';
  end if;

  update public.admission_workflows
  set active_version_id = null,
      updated_at = now()
  where school_id = v_school_id
    and active_version_id is not null
    and id <> p_workflow_id;

  update public.admission_workflows
  set active_version_id = p_version_id,
      updated_at = now()
  where id = p_workflow_id
    and school_id = v_school_id;
  if not found then
    raise exception 'workflow not found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'workflow_id', p_workflow_id,
    'workflow_version_id', p_version_id,
    'version', v_version,
    'active', true
  );
end;
$$;

revoke all on function public.activate_admission_workflow(uuid, uuid)
  from public, anon;
grant execute on function public.activate_admission_workflow(uuid, uuid)
  to authenticated;

commit;
