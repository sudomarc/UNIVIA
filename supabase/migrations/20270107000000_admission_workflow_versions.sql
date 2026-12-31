-- UNIVIA — brouillons et snapshots publiés de workflows Admissions (#670).
-- Migration additive; NON appliquée en Production. Toute mutation distante
-- exige les prérequis de sauvegarde, retour et revue humaine du runbook.

begin;

create table if not exists public.admission_workflows (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  workflow_key text not null
    check (workflow_key ~ '^[a-z][a-z0-9_-]{0,63}$'),
  draft_definition jsonb not null
    check (
      jsonb_typeof(draft_definition) = 'object'
      and draft_definition ->> 'id' = workflow_key
      and draft_definition ->> 'caseType' = 'admissions'
      and (draft_definition ->> 'version') ~ '^[1-9][0-9]*$'
    ),
  draft_updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, workflow_key),
  unique (id, school_id)
);

create table if not exists public.admission_workflow_versions (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null,
  school_id uuid not null,
  version integer not null check (version > 0),
  definition jsonb not null
    check (
      jsonb_typeof(definition) = 'object'
      and definition ->> 'caseType' = 'admissions'
      and definition ->> 'version' = version::text
    ),
  published_by uuid not null references auth.users(id) on delete restrict,
  published_at timestamptz not null default now(),
  constraint admission_workflow_versions_workflow_school_fk
    foreign key (workflow_id, school_id)
    references public.admission_workflows (id, school_id)
    on delete restrict,
  unique (workflow_id, version),
  unique (id, workflow_id, school_id)
);

create index if not exists admission_workflows_school_updated_idx
  on public.admission_workflows (school_id, updated_at desc);
create index if not exists admission_workflow_versions_history_idx
  on public.admission_workflow_versions (school_id, workflow_id, version desc);

alter table public.admission_workflows enable row level security;
alter table public.admission_workflow_versions enable row level security;

revoke all on public.admission_workflows, public.admission_workflow_versions
  from anon, authenticated;
grant select, insert, update on public.admission_workflows to authenticated;
grant select, insert on public.admission_workflow_versions to authenticated;
grant all on public.admission_workflows, public.admission_workflow_versions
  to service_role;

drop policy if exists "admission workflows read entitled tenant"
  on public.admission_workflows;
create policy "admission workflows read entitled tenant"
  on public.admission_workflows
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'admissions')
    and exists (
      select 1
      from public.school_entitlements e
      where e.school_id = admission_workflows.school_id
        and e.active_modules @> array['admissions']::text[]
    )
    and exists (
      select 1
      from public.school_subscriptions s
      where s.school_id = admission_workflows.school_id
        and s.status = 'active'
        and s.current_period_end > now()
    )
  );

drop policy if exists "admission workflows create entitled tenant"
  on public.admission_workflows;
create policy "admission workflows create entitled tenant"
  on public.admission_workflows
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'admissions')
    and draft_updated_by = (select auth.uid())
    and exists (
      select 1
      from public.school_entitlements e
      where e.school_id = admission_workflows.school_id
        and e.active_modules @> array['admissions']::text[]
    )
    and exists (
      select 1
      from public.school_subscriptions s
      where s.school_id = admission_workflows.school_id
        and s.status = 'active'
        and s.current_period_end > now()
    )
  );

drop policy if exists "admission workflows update entitled tenant"
  on public.admission_workflows;
create policy "admission workflows update entitled tenant"
  on public.admission_workflows
  for update to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'admissions')
    and exists (
      select 1
      from public.school_entitlements e
      where e.school_id = admission_workflows.school_id
        and e.active_modules @> array['admissions']::text[]
    )
    and exists (
      select 1
      from public.school_subscriptions s
      where s.school_id = admission_workflows.school_id
        and s.status = 'active'
        and s.current_period_end > now()
    )
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'admissions')
    and draft_updated_by = (select auth.uid())
    and exists (
      select 1
      from public.school_entitlements e
      where e.school_id = admission_workflows.school_id
        and e.active_modules @> array['admissions']::text[]
    )
    and exists (
      select 1
      from public.school_subscriptions s
      where s.school_id = admission_workflows.school_id
        and s.status = 'active'
        and s.current_period_end > now()
    )
  );

drop policy if exists "admission workflow versions read entitled tenant"
  on public.admission_workflow_versions;
create policy "admission workflow versions read entitled tenant"
  on public.admission_workflow_versions
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'admissions')
    and exists (
      select 1 from public.school_entitlements e
      where e.school_id = admission_workflow_versions.school_id
        and e.active_modules @> array['admissions']::text[]
    )
    and exists (
      select 1 from public.school_subscriptions s
      where s.school_id = admission_workflow_versions.school_id
        and s.status = 'active'
        and s.current_period_end > now()
    )
  );

drop policy if exists "admission workflow versions publish entitled tenant"
  on public.admission_workflow_versions;
create policy "admission workflow versions publish entitled tenant"
  on public.admission_workflow_versions
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin', 'admissions')
    and published_by = (select auth.uid())
    and exists (
      select 1 from public.admission_workflows w
      where w.id = admission_workflow_versions.workflow_id
        and w.school_id = admission_workflow_versions.school_id
        and w.workflow_key = admission_workflow_versions.definition ->> 'id'
    )
    and exists (
      select 1 from public.school_entitlements e
      where e.school_id = admission_workflow_versions.school_id
        and e.active_modules @> array['admissions']::text[]
    )
    and exists (
      select 1 from public.school_subscriptions s
      where s.school_id = admission_workflow_versions.school_id
        and s.status = 'active'
        and s.current_period_end > now()
    )
  );

commit;
