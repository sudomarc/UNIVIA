-- #670: Make publication retries return the same immutable version.
-- Additive only; do not apply to Supabase Production without the required approval.

begin;

alter table public.admission_workflow_versions
  add column if not exists publish_idempotency_key text,
  add column if not exists publish_request_hash text;

alter table public.admission_workflow_versions
  add constraint admission_workflow_versions_publish_idempotency_pair_check
  check (
    (publish_idempotency_key is null and publish_request_hash is null)
    or (
      publish_idempotency_key is not null
      and publish_request_hash is not null
      and publish_idempotency_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$'
      and publish_request_hash ~ '^[0-9a-f]{64}$'
    )
  );

create unique index admission_workflow_versions_publish_key_uidx
  on public.admission_workflow_versions (workflow_id, publish_idempotency_key)
  where publish_idempotency_key is not null;

commit;
