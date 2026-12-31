-- UNIVIA — Require an exact audited reason when replaying an Admissions
-- instruction. A matching status alone is not enough to identify a retry.
begin;

create or replace function public.transition_application(
  p_application_id uuid,
  p_target_status text,
  p_reason text,
  p_correlation_id uuid,
  p_document_ids uuid[] default '{}'::uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications%rowtype;
  v_program public.admission_programs%rowtype;
  v_school_id uuid;
  v_role text;
  v_required jsonb;
  v_doc jsonb;
  v_code text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_existing_reason text;
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_target_status not in (
    'under_review', 'additional_docs_requested', 'accepted', 'rejected', 'withdrawn'
  ) then
    raise exception 'unsupported target status' using errcode = '22023';
  end if;

  select * into v_application
  from public.applications
  where id = p_application_id
  for update;
  if not found then
    raise exception 'application not found' using errcode = 'P0002';
  end if;

  v_school_id := v_application.school_id;
  if v_school_id is distinct from (select private.current_school_id()) then
    raise exception 'application outside current school' using errcode = '42501';
  end if;

  v_role := (select private.current_school_role());

  if p_target_status in ('accepted', 'rejected') then
    if v_role <> 'director' then
      raise exception 'only the institutional authority may decide' using errcode = '42501';
    end if;
    if v_reason is null or length(v_reason) < 5 then
      raise exception 'decision reason required' using errcode = '22023';
    end if;
  elsif v_role not in ('director', 'admin', 'admissions') then
    raise exception 'admissions permission required' using errcode = '42501';
  end if;

  -- This branch is reached only after the row lock and the same actor,
  -- tenant, role and reason checks required for a new transition.
  if v_application.status = p_target_status then
    if p_target_status in ('accepted', 'rejected') then
      if v_application.decision_reason is distinct from v_reason then
        raise exception 'decision replay does not match existing outcome' using errcode = '22023';
      end if;
    else
      select e.reason into v_existing_reason
      from public.application_events e
      where e.application_id = v_application.id
        and e.event_type = case p_target_status
          when 'under_review' then 'review_started'
          when 'additional_docs_requested' then 'additional_docs_requested'
          when 'withdrawn' then 'withdrawn'
        end
        and e.old_data ->> 'status' is distinct from e.new_data ->> 'status'
        and e.new_data ->> 'status' = p_target_status
      order by e.created_at desc, e.id desc
      limit 1;
      if not found or v_existing_reason is distinct from v_reason then
        raise exception 'transition replay does not match existing outcome' using errcode = '22023';
      end if;
    end if;

    return jsonb_build_object(
      'application_id', v_application.id,
      'status', v_application.status,
      'reviewed_at', v_application.reviewed_at,
      'decided_at', v_application.decided_at,
      'decision_reason', v_application.decision_reason,
      'idempotent', true
    );
  end if;

  select * into v_program
  from public.admission_programs
  where id = v_application.admission_program_id;

  if p_target_status in ('accepted', 'rejected') then
    v_required := coalesce(v_program.required_documents, '[]'::jsonb);
    if jsonb_typeof(v_required) = 'array' then
      for v_doc in select value from jsonb_array_elements(v_required) loop
        if jsonb_typeof(v_doc) = 'string' then
          v_code := v_doc #>> '{}';
        else
          v_code := coalesce(v_doc ->> 'code', v_doc ->> 'type', v_doc ->> 'id');
        end if;
        if v_code is null then continue; end if;
        if not exists (
          select 1 from public.application_documents d
          where d.application_id = v_application.id
            and d.document_type = v_code
            and d.verification_status = 'verified'
        ) then
          raise exception 'required document not verified: %', v_code using errcode = '22023';
        end if;
      end loop;
    end if;
  end if;

  perform set_config('univia.admission_reason', coalesce(v_reason, ''), true);
  perform set_config('univia.correlation_id', coalesce(p_correlation_id::text, ''), true);
  perform set_config('univia.document_ids', array_to_string(coalesce(p_document_ids, '{}'), ','), true);

  update public.applications
  set status = p_target_status,
      updated_at = now(),
      reviewed_at = case
        when p_target_status in ('under_review', 'additional_docs_requested') then now()
        else reviewed_at
      end,
      reviewed_by = case
        when p_target_status in ('under_review', 'additional_docs_requested') then auth.uid()
        else reviewed_by
      end,
      decided_at = case
        when p_target_status in ('accepted', 'rejected') then now()
        else decided_at
      end,
      decided_by = case
        when p_target_status in ('accepted', 'rejected') then auth.uid()
        else decided_by
      end,
      decision_reason = case
        when p_target_status in ('accepted', 'rejected') then v_reason
        else decision_reason
      end
  where id = v_application.id
  returning * into v_application;

  return jsonb_build_object(
    'application_id', v_application.id,
    'status', v_application.status,
    'reviewed_at', v_application.reviewed_at,
    'decided_at', v_application.decided_at,
    'decision_reason', v_application.decision_reason
  );
end;
$$;

revoke all on function public.transition_application(uuid, text, text, uuid, uuid[])
  from public, anon;
grant execute on function public.transition_application(uuid, text, text, uuid, uuid[])
  to authenticated;

commit;
