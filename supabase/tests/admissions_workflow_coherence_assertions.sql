-- Synthetic PostgreSQL assertions for the admissions workflow coherence fixes.
--
-- It covers three concrete defects that unit tests cannot reach because they
-- live in the database:
--   1. candidate submission was impossible: the client wrote `submitted_at`
--      while the transition trigger forbids any institutional-field write;
--   2. `transition_application` let a school `admin` record an official
--      decision, which the capability matrix reserves to the director;
--   3. an official decision could be recorded without any motive.

grant usage on schema public to authenticated;
grant execute on function auth.uid() to authenticated;

-- Fixture owner context: no authenticated actor, we write the seed directly.
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- Candidate accounts mirror the auth.users rows, as in a real deployment.
insert into auth.users(id)
values
  ('c0ffee00-0000-4000-8000-000000000001'),
  ('c0ffee00-0000-4000-8000-000000000002')
on conflict (id) do nothing;

insert into public.candidates(id, email, password_hash, full_name)
values
  ('c0ffee00-0000-4000-8000-000000000001', 'coherence-candidate-a@example.invalid', 'synthetic-hash', 'Coherence Candidate A'),
  ('c0ffee00-0000-4000-8000-000000000002', 'coherence-candidate-b@example.invalid', 'synthetic-hash', 'Coherence Candidate B')
on conflict (id) do nothing;

insert into public.programs(id, school_id, department_id, lmd_level_id, name, code, degree_type)
values
  ('c0ffee00-0000-4000-8000-000000000004',
   '11111111-1111-4111-8111-111111111111',
   'aaaaaaaa-0000-4000-8000-000000000002',
   'aaaaaaaa-0000-4000-8000-000000000003',
   'Coherence A', 'COA', 'Licence'),
  ('c0ffee00-0000-4000-8000-000000000005',
   '11111111-1111-4111-8111-111111111111',
   'aaaaaaaa-0000-4000-8000-000000000002',
   'aaaaaaaa-0000-4000-8000-000000000003',
   'Coherence B', 'COB', 'Licence')
on conflict (id) do nothing;

insert into public.admission_programs(
  id, school_id, program_id, academic_year_id, is_published,
  application_opens_at, application_closes_at, required_documents
)
values
  ('c0ffee00-0000-4000-8000-000000000003',
   '11111111-1111-4111-8111-111111111111',
   'c0ffee00-0000-4000-8000-000000000004',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true, null, null, '[]'::jsonb),
  ('c0ffee00-0000-4000-8000-000000000006',
   '11111111-1111-4111-8111-111111111111',
   'c0ffee00-0000-4000-8000-000000000005',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true, null, null, '[]'::jsonb)
on conflict (id) do nothing;

-- Two drafts owned by the first candidate and one file under instruction.
insert into public.applications(id, candidate_id, admission_program_id, school_id, reference, status, form_data)
values
  ('c0ffee00-0000-4000-8000-000000000011',
   'c0ffee00-0000-4000-8000-000000000001',
   'c0ffee00-0000-4000-8000-000000000003',
   '11111111-1111-4111-8111-111111111111',
   'SYNTHETIC-COHERENCE-DRAFT-1', 'draft', '{"step":1}'::jsonb),
  ('c0ffee00-0000-4000-8000-000000000012',
   'c0ffee00-0000-4000-8000-000000000001',
   'c0ffee00-0000-4000-8000-000000000006',
   '11111111-1111-4111-8111-111111111111',
   'SYNTHETIC-COHERENCE-DRAFT-2', 'draft', '{}'::jsonb),
  ('c0ffee00-0000-4000-8000-000000000013',
   'c0ffee00-0000-4000-8000-000000000002',
   'c0ffee00-0000-4000-8000-000000000003',
   '11111111-1111-4111-8111-111111111111',
   'SYNTHETIC-COHERENCE-REVIEW', 'under_review', '{}'::jsonb)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 1. Candidate submission is a server-owned transition
-- ---------------------------------------------------------------------------
set role authenticated;

select set_config('request.jwt.claim.sub', '', false);
do $$
begin
  perform public.submit_candidate_application(
    'c0ffee00-0000-4000-8000-000000000011', null, null
  );
  raise exception 'submit_candidate_application_allowed_an_unauthenticated_call';
exception when insufficient_privilege then
  null;
end
$$;

-- Another candidate's application is never reachable.
select set_config('request.jwt.claim.sub', 'c0ffee00-0000-4000-8000-000000000002', false);
do $$
begin
  perform public.submit_candidate_application(
    'c0ffee00-0000-4000-8000-000000000011', null, null
  );
  raise exception 'submit_candidate_application_accepted_a_foreign_application';
exception when insufficient_privilege then
  null;
end
$$;

-- The owner submits: the status moves and only the database stamps submitted_at.
select set_config('request.jwt.claim.sub', 'c0ffee00-0000-4000-8000-000000000001', false);
do $$
declare
  v_status text;
  v_submitted_at timestamptz;
begin
  perform public.submit_candidate_application(
    'c0ffee00-0000-4000-8000-000000000011',
    '{"step":1,"comment":"synthetic"}'::jsonb,
    'c0ffee00-0000-4000-8000-000000000099'
  );

  select status, submitted_at into v_status, v_submitted_at
  from public.applications
  where id = 'c0ffee00-0000-4000-8000-000000000011';

  if v_status <> 'submitted' then
    raise exception 'submit_candidate_application_did_not_move_to_submitted';
  end if;
  if v_submitted_at is null then
    raise exception 'submitted_at_was_not_stamped_by_the_database';
  end if;
  if not exists (
    select 1 from public.application_events
    where application_id = 'c0ffee00-0000-4000-8000-000000000011'
      and event_type = 'submitted'
      and actor_role = 'candidate'
  ) then
    raise exception 'candidate_submission_audit_event_missing';
  end if;
end
$$;

-- A live application cannot be submitted twice.
do $$
begin
  perform public.submit_candidate_application(
    'c0ffee00-0000-4000-8000-000000000011', null, null
  );
  raise exception 'submit_candidate_application_accepted_a_second_submission';
exception when data_exception then
  null;
end
$$;

-- The candidate may never rewrite their own submission timestamp afterwards.
do $$
begin
  update public.applications
  set submitted_at = now() - interval '1 day'
  where id = 'c0ffee00-0000-4000-8000-000000000011';
  raise exception 'candidate_rewrote_submitted_at';
exception when insufficient_privilege then
  null;
end
$$;

-- ---------------------------------------------------------------------------
-- 2. The narrowed guard still allows a legitimate submission
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claim.sub', 'c0ffee00-0000-4000-8000-000000000001', false);
do $$
declare
  v_submitted_at timestamptz;
begin
  perform public.submit_candidate_application(
    'c0ffee00-0000-4000-8000-000000000012', null, null
  );

  select submitted_at into v_submitted_at
  from public.applications
  where id = 'c0ffee00-0000-4000-8000-000000000012';

  if v_submitted_at is null then
    raise exception 'second_submission_did_not_receive_a_server_timestamp';
  end if;

  -- Everything else stays forbidden for a candidate.
  begin
    update public.applications
    set decided_at = now(), decided_by = auth.uid()
    where id = 'c0ffee00-0000-4000-8000-000000000012';
    raise exception 'candidate_could_write_decision_fields';
  exception when insufficient_privilege then
    null;
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- 3. The official decision stays reserved to the director and needs a motive
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '99999999-9999-4999-8999-999999999999', false);
do $$
begin
  perform public.transition_application(
    'c0ffee00-0000-4000-8000-000000000013',
    'accepted',
    'Dossier complet, pièces vérifiées.',
    'c0ffee00-0000-4000-8000-000000000098'
  );
  raise exception 'school_admin_recorded_an_official_decision';
exception when insufficient_privilege then
  null;
end
$$;

select set_config('request.jwt.claim.sub', '33333333-3333-3333-8333-333333333333', false);
do $$
begin
  perform public.transition_application(
    'c0ffee00-0000-4000-8000-000000000013',
    'accepted',
    'Dossier complet, pièces vérifiées.',
    'c0ffee00-0000-4000-8000-000000000098'
  );
  raise exception 'admissions_officer_recorded_an_official_decision';
exception when insufficient_privilege then
  null;
end
$$;

select set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', false);
do $$
begin
  perform public.transition_application(
    'c0ffee00-0000-4000-8000-000000000013',
    'accepted',
    'Dossier complet, pièces vérifiées.',
    'c0ffee00-0000-4000-8000-000000000098'
  );
  raise exception 'registrar_recorded_an_official_decision';
exception when insufficient_privilege then
  null;
end
$$;

-- A missing motive is refused even for the director.
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', false);
do $$
begin
  perform public.transition_application(
    'c0ffee00-0000-4000-8000-000000000013', 'rejected', 'non', null
  );
  raise exception 'decision_was_recorded_without_a_motive';
exception when data_exception then
  null;
end
$$;

-- The director may decide with a motive, and the decision is attributed.
do $$
declare
  v_status text;
  v_decided_by uuid;
  v_reason text;
begin
  perform public.transition_application(
    'c0ffee00-0000-4000-8000-000000000013',
    'accepted',
    'Dossier complet, pièces vérifiées par les admissions.',
    'c0ffee00-0000-4000-8000-000000000098'
  );

  select status, decided_by, decision_reason into v_status, v_decided_by, v_reason
  from public.applications
  where id = 'c0ffee00-0000-4000-8000-000000000013';

  if v_status <> 'accepted' then
    raise exception 'director_could_not_accept_the_application';
  end if;
  if v_decided_by is distinct from '44444444-4444-4444-8444-444444444444' then
    raise exception 'decision_was_not_attributed_to_the_director';
  end if;
  if coalesce(v_reason, '') = '' then
    raise exception 'decision_reason_was_not_persisted';
  end if;
  if not exists (
    select 1 from public.application_events
    where application_id = 'c0ffee00-0000-4000-8000-000000000013'
      and event_type = 'accepted'
      and actor_role = 'director'
      and correlation_id = 'c0ffee00-0000-4000-8000-000000000098'
  ) then
    raise exception 'director_decision_audit_event_missing';
  end if;

  -- A decided application cannot be decided twice.
  begin
    perform public.transition_application(
      'c0ffee00-0000-4000-8000-000000000013',
      'rejected',
      'Changement de décision interdit.',
      null
    );
    raise exception 'decision_could_be_changed_after_being_recorded';
  exception when data_exception then
    null;
  end;
end
$$;

reset role;
select set_config('request.jwt.claim.sub', '', false);
select 'Admissions workflow coherence assertions passed' as result;