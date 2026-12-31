-- Assertions for the complete Admissions candidate lifecycle.
--
-- Every check below is a real behavioural run against PostgreSQL 17 with the
-- migrations applied in order. A failed check raises and stops the job.
--
-- Sequence proven, in order:
--   candidate submits → admissions instructs → director decides →
--   registrar converts → second conversion is idempotent
-- plus the negative controls for each actor at each step.

do $$
declare
  admissions_lifecycle_app_id constant uuid := 'aaaaaaaa-0000-4000-8000-000000000009';
  document_id    constant uuid := 'eeeeeeee-0000-4000-8000-000000000001';
  candidate_id   constant uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
  admissions_id  constant uuid := 'aaaaaaaa-0000-4000-8000-000000000002';
  director_id    constant uuid := 'aaaaaaaa-0000-4000-8000-000000000003';
  registrar_id   constant uuid := 'aaaaaaaa-0000-4000-8000-000000000004';
  admin_id       constant uuid := 'aaaaaaaa-0000-4000-8000-000000000005';
  foreign_id     constant uuid := 'aaaaaaaa-0000-4000-8000-000000000006';
  class_id       constant uuid := 'cccccccc-0000-4000-8000-00000000000c';
  curriculum_id  constant uuid := 'aaaaaaaa-0000-4000-8000-000000000005';
  second_curriculum_id constant uuid := 'dddddddd-0000-4000-8000-000000000005';

  v_status text;
  v_submitted_at timestamptz;
  v_rows bigint;
  v_student_id uuid;
  v_second_student_id uuid;
  v_student_candidate_id uuid;
  v_second_application_candidate_id uuid;
  v_primary_application_student_id uuid;
  v_matricule text;
  v_result jsonb;
  v_events int;
  v_decision_events int;
  v_decided_at timestamptz;
  v_review_events int;
  v_reviewed_at timestamptz;
  v_notifications int;
  v_error text;
begin
  if (select workflow_version_id from public.applications
      where id = admissions_lifecycle_app_id)
     is distinct from 'aaaaaaaa-0000-4000-8000-000000000021'::uuid then
    raise exception 'application did not retain the active published workflow version';
  end if;

  -- =========================================================================
  -- 1. The candidate submits their own draft (PATCH submit=true)
  -- =========================================================================
  perform set_config('request.jwt.claim.sub', candidate_id::text, true);
  set local role authenticated;

  update public.applications
  set status = 'submitted',
      submitted_at = '2020-01-01T00:00:00Z'::timestamptz,  -- client-supplied value
      form_data = '{"nom":"Diallo"}'::jsonb
  where id = admissions_lifecycle_app_id;

  select status, submitted_at into v_status, v_submitted_at
  from public.applications where id = admissions_lifecycle_app_id;
  if v_status is distinct from 'submitted' then
    raise exception 'candidate submission did not persist (status=%)', v_status;
  end if;
  -- The submission instant is institutional metadata: the client value is ignored.
  if v_submitted_at is null or v_submitted_at < '2024-01-01T00:00:00Z'::timestamptz then
    raise exception 'submitted_at must be imposed by the server, got %', v_submitted_at;
  end if;

  -- A candidate can neither backdate the submission nor touch institutional fields.
  begin
    update public.applications
    set submitted_at = '2019-01-01T00:00:00Z'::timestamptz
    where id = admissions_lifecycle_app_id;
    raise exception 'REFUSED_BACKDATE' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_BACKDATE%' then
      raise exception 'candidate submission is broken: %', v_error;
    end if;
    if v_error not like '%imposed by the server%' then
      raise exception 'unexpected error while backdating: %', v_error;
    end if;
  end;

  begin
    update public.applications
    set status = 'accepted', decided_by = candidate_id, decided_at = now(),
        decision_reason = 'auto-decision'
    where id = admissions_lifecycle_app_id;
    raise exception 'REFUSED_DECISION' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_DECISION%' then
      raise exception 'candidate decision is possible: %', v_error;
    end if;
  end;

  -- The candidate's own decision attempt must have changed nothing at all.
  if exists (
    select 1 from public.applications
    where id = admissions_lifecycle_app_id
      and (status is distinct from 'submitted'
        or decided_by is not null or decided_at is not null
        or decision_reason is not null)
  ) then
    raise exception 'candidate decision was applied';
  end if;

  -- A candidate cannot verify their own document: the verification columns must
  -- stay untouched even though the row is visible to them.
  update public.application_documents
  set verification_status = 'rejected', rejection_reason = 'je change d avis'
  where id = document_id;

  if exists (
    select 1 from public.application_documents
    where id = document_id and verification_status <> 'verified'
  ) then
    raise exception 'candidate was able to reject their own document';
  end if;

  reset role;

  -- =========================================================================
  -- 2. Admissions instructs the file; it cannot decide or convert
  -- =========================================================================
  perform set_config('request.jwt.claim.sub', admissions_id::text, true);
  set local role authenticated;

  perform public.transition_application(admissions_lifecycle_app_id, 'under_review', 'Dossier complet', gen_random_uuid());

  begin
    perform public.transition_application(admissions_lifecycle_app_id, 'accepted', 'Dossier conforme', gen_random_uuid());
    raise exception 'REFUSED_ADMISSIONS_DECISION' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_ADMISSIONS_DECISION%' then
      raise exception 'admissions decision is possible: %', v_error;
    end if;
  end;

  begin
    perform public.convert_application_to_student(admissions_lifecycle_app_id, class_id, curriculum_id, gen_random_uuid());
    raise exception 'REFUSED_ADMISSIONS_CONVERT' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_ADMISSIONS_CONVERT%' then
      raise exception 'admissions conversion is possible: %', v_error;
    end if;
  end;

  select status into v_status from public.applications where id = admissions_lifecycle_app_id;
  if v_status is distinct from 'under_review' then
    raise exception 'instruction did not persist (status=%)', v_status;
  end if;

  select reviewed_at into v_reviewed_at
  from public.applications
  where id = admissions_lifecycle_app_id;
  select count(*) into v_review_events
  from public.application_events
  where application_id = admissions_lifecycle_app_id and event_type = 'review_started';

  v_result := public.transition_application(
    admissions_lifecycle_app_id, 'under_review', 'Dossier complet', gen_random_uuid()
  );
  if (v_result ->> 'idempotent')::boolean is not true then
    raise exception 'same-instruction retry was not marked idempotent: %', v_result;
  end if;
  if (select reviewed_at from public.applications where id = admissions_lifecycle_app_id)
     is distinct from v_reviewed_at then
    raise exception 'same-instruction retry changed the review timestamp';
  end if;
  if (select count(*) from public.application_events
      where application_id = admissions_lifecycle_app_id and event_type = 'review_started')
     is distinct from v_review_events then
    raise exception 'same-instruction retry created a duplicate review event';
  end if;

  begin
    perform public.transition_application(
      admissions_lifecycle_app_id, 'under_review', 'Motif différent au rejeu', gen_random_uuid()
    );
    raise exception 'REFUSED_DIFFERENT_INSTRUCTION_REPLAY' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_DIFFERENT_INSTRUCTION_REPLAY%' then
      raise exception 'a different instruction reason was accepted as an idempotent replay';
    end if;
    if v_error not like '%transition replay does not match existing outcome%' then
      raise exception 'unexpected error for a different instruction replay: %', v_error;
    end if;
  end;
  if (select reviewed_at from public.applications where id = admissions_lifecycle_app_id)
     is distinct from v_reviewed_at then
    raise exception 'rejected instruction replay changed the review timestamp';
  end if;
  if (select count(*) from public.application_events
      where application_id = admissions_lifecycle_app_id and event_type = 'review_started')
     is distinct from v_review_events then
    raise exception 'rejected instruction replay created an audit event';
  end if;

  reset role;

  -- =========================================================================
  -- 3. An admin cannot decide either (ADR-0003 reserves it to the director)
  -- =========================================================================
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  set local role authenticated;

  begin
    perform public.transition_application(admissions_lifecycle_app_id, 'accepted', 'Dossier conforme', gen_random_uuid());
    raise exception 'REFUSED_ADMIN_DECISION' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_ADMIN_DECISION%' then
      raise exception 'admin decision is possible: %', v_error;
    end if;
    if v_error not like '%director%' and v_error not like '%institutional authority%' then
      raise exception 'admin decision must be refused before the row is written, got %', v_error;
    end if;
  end;

  select status into v_status from public.applications where id = admissions_lifecycle_app_id;
  if v_status is distinct from 'under_review' then
    raise exception 'admin decision changed the status to %', v_status;
  end if;

  reset role;

  -- =========================================================================
  -- 4. The director records the official decision with a reason
  -- =========================================================================
  perform set_config('request.jwt.claim.sub', director_id::text, true);
  set local role authenticated;

  -- A missing or too-short reason must be refused.
  begin
    perform public.transition_application(admissions_lifecycle_app_id, 'accepted', 'non', gen_random_uuid());
    raise exception 'REFUSED_SHORT_REASON' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_SHORT_REASON%' then
      raise exception 'a 3-character decision reason was accepted';
    end if;
  end;

  perform public.transition_application(admissions_lifecycle_app_id, 'accepted', 'Dossier conforme et complet', gen_random_uuid());

  select status into v_status from public.applications where id = admissions_lifecycle_app_id;
  if v_status is distinct from 'accepted' then
    raise exception 'director decision did not persist (status=%)', v_status;
  end if;

  if not exists (
    select 1 from public.applications
    where id = admissions_lifecycle_app_id and decided_by = director_id and decided_at is not null
      and length(btrim(decision_reason)) >= 5
  ) then
    raise exception 'decision must be attributed, timestamped and motivated';
  end if;

  select decided_at into v_decided_at
  from public.applications
  where id = admissions_lifecycle_app_id;
  select count(*) into v_decision_events
  from public.application_events
  where application_id = admissions_lifecycle_app_id and event_type = 'accepted';

  v_result := public.transition_application(
    admissions_lifecycle_app_id, 'accepted', 'Dossier conforme et complet', gen_random_uuid()
  );
  if (v_result ->> 'idempotent')::boolean is not true then
    raise exception 'same-outcome retry was not marked idempotent: %', v_result;
  end if;
  if (select decided_at from public.applications where id = admissions_lifecycle_app_id)
     is distinct from v_decided_at then
    raise exception 'same-outcome retry changed the decision timestamp';
  end if;
  if (select count(*) from public.application_events
      where application_id = admissions_lifecycle_app_id and event_type = 'accepted')
     is distinct from v_decision_events then
    raise exception 'same-outcome retry created a duplicate decision event';
  end if;

  begin
    perform public.transition_application(
      admissions_lifecycle_app_id, 'accepted', 'Motif différent au rejeu', gen_random_uuid()
    );
    raise exception 'REFUSED_DIFFERENT_DECISION_REPLAY' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_DIFFERENT_DECISION_REPLAY%' then
      raise exception 'a different decision reason was accepted as an idempotent replay';
    end if;
    if v_error not like '%decision replay does not match existing outcome%' then
      raise exception 'unexpected error for a different decision replay: %', v_error;
    end if;
  end;

  reset role;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  set local role authenticated;
  begin
    perform public.transition_application(
      admissions_lifecycle_app_id, 'accepted', 'Dossier conforme et complet', gen_random_uuid()
    );
    raise exception 'REFUSED_ADMIN_DECISION_REPLAY' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_ADMIN_DECISION_REPLAY%' then
      raise exception 'an admin replayed a director-only decision';
    end if;
    if v_error not like '%only the institutional authority may decide%' then
      raise exception 'unexpected error for an admin decision replay: %', v_error;
    end if;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', director_id::text, true);
  set local role authenticated;

  -- A second decision on the same application is not allowed.
  begin
    perform public.transition_application(admissions_lifecycle_app_id, 'rejected', 'Changement d avis', gen_random_uuid());
    raise exception 'REFUSED_SECOND_DECISION' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_SECOND_DECISION%' then
      raise exception 'a second decision was accepted';
    end if;
  end;

  reset role;

  -- =========================================================================
  -- 5. Scolarité converts; the call is idempotent
  -- =========================================================================
  perform set_config('request.jwt.claim.sub', registrar_id::text, true);
  set local role authenticated;

  v_result := public.convert_application_to_student(admissions_lifecycle_app_id, class_id, curriculum_id, gen_random_uuid());
  v_student_id := (v_result ->> 'student_id')::uuid;
  v_matricule := v_result ->> 'matricule';

  if v_student_id is null or v_matricule is null then
    raise exception 'conversion did not return a student and a matricule';
  end if;

  select s.candidate_id into v_student_candidate_id
  from public.students s
  where s.id = v_student_id
    and s.school_id = '11111111-1111-4111-8111-111111111111';

  if v_student_candidate_id is distinct from candidate_id then
    raise exception 'converted student candidate link is incorrect: expected %, got %',
      candidate_id, v_student_candidate_id;
  end if;

  -- Idempotence: a repeated call returns the same student and matricule,
  -- and creates no second student row.
  v_result := public.convert_application_to_student(admissions_lifecycle_app_id, class_id, curriculum_id, gen_random_uuid());
  if (v_result ->> 'student_id')::uuid is distinct from v_student_id
     or v_result ->> 'matricule' is distinct from v_matricule
     or (v_result ->> 'idempotent')::boolean is not true then
    raise exception 'conversion is not idempotent: %', v_result;
  end if;

  if (select count(*) from public.students) <> 1 then
    raise exception 'repeated conversion created % students', (select count(*) from public.students);
  end if;

  -- Verify both durable relationships before exercising cross-application idempotence.
  select converted_student_id
    into v_primary_application_student_id
  from public.applications
  where id = admissions_lifecycle_app_id;
  if v_primary_application_student_id is distinct from v_student_id then
    raise exception 'primary application mapping mismatch: expected %, got %',
      v_student_id, v_primary_application_student_id;
  end if;

  select a.candidate_id
    into v_second_application_candidate_id
  from public.applications a
  where a.id = 'dddddddd-0000-4000-8000-00000000000d';
  if v_second_application_candidate_id is distinct from candidate_id then
    raise exception 'second application candidate mismatch: expected %, got %',
      candidate_id, v_second_application_candidate_id;
  end if;

  -- A different accepted application for the same candidate must be refused.
  -- It must not create another student or steal the first application's link.
  begin
    perform public.convert_application_to_student(
      'dddddddd-0000-4000-8000-00000000000d', class_id, second_curriculum_id, gen_random_uuid()
    );
    raise exception 'second application conversion should have been refused';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error not like 'candidate already converted in this school%' then
      raise;
    end if;
  end;

  if (select count(*) from public.students) <> 1 then
    raise exception 'second application created another student: %', (select count(*) from public.students);
  end if;

  select status, converted_student_id
    into v_status, v_second_student_id
  from public.applications
  where id = 'dddddddd-0000-4000-8000-00000000000d';
  if v_status <> 'accepted' or v_second_student_id is not null then
    raise exception 'refused application was mutated: status %, student %', v_status, v_second_student_id;
  end if;

  select status into v_status from public.applications where id = admissions_lifecycle_app_id;
  if v_status is distinct from 'converted' then
    raise exception 'application status after conversion is %', v_status;
  end if;

  -- A conversion refused for another school's staff.
  reset role;
  perform set_config('request.jwt.claim.sub', foreign_id::text, true);
  set local role authenticated;

  begin
    perform public.transition_application(admissions_lifecycle_app_id, 'withdrawn', 'test', gen_random_uuid());
    raise exception 'REFUSED_FOREIGN' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_FOREIGN%' then
      raise exception 'cross-tenant transition is possible: %', v_error;
    end if;
  end;

  reset role;

  -- =========================================================================
  -- 6. Audit trail: exactly one immutable event per transition, no leak
  -- =========================================================================
  -- The matricule is permanent: not even a fully privileged writer may change
  -- it, so the check runs as the database owner.
  reset role;
  begin
    update public.students set matricule = 'FORGED-0001' where id = v_student_id;
    raise exception 'REFUSED_MATRICULE' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_MATRICULE%' then
      raise exception 'matricule is modifiable';
    end if;
  end;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', director_id::text, true);

  select count(*) into v_events from public.application_events
  where application_id = admissions_lifecycle_app_id;
  if v_events < 5 then
    raise exception 'expected at least 5 audit events, found %', v_events;
  end if;

  for v_status in
    select event_type from public.application_events where application_id = admissions_lifecycle_app_id
  loop
    if v_status not in ('created', 'doc_uploaded', 'submitted', 'review_started', 'accepted', 'converted_to_student') then
      raise exception 'unexpected audit event %', v_status;
    end if;
  end loop;

  -- The candidate's submission, the instruction and the decision are each
  -- attributed to the actor who performed them.
  if not exists (select 1 from public.application_events where application_id = admissions_lifecycle_app_id and event_type = 'submitted'     and actor_role = 'candidate')   then raise exception 'submission event not attributed to the candidate'; end if;
  if not exists (select 1 from public.application_events where application_id = admissions_lifecycle_app_id and event_type = 'review_started' and actor_role = 'admissions')  then raise exception 'instruction event not attributed to admissions'; end if;
  if not exists (select 1 from public.application_events where application_id = admissions_lifecycle_app_id and event_type = 'accepted'      and actor_role = 'director')    then raise exception 'decision event not attributed to the director'; end if;
  if not exists (select 1 from public.application_events where application_id = admissions_lifecycle_app_id and event_type = 'converted_to_student' and actor_role = 'registrar') then raise exception 'conversion event not attributed to scolarite'; end if;

  -- Events are immutable and never leak internal notes.
  if exists (
    select 1 from public.application_events
    where application_id = admissions_lifecycle_app_id
      and ((old_data ? 'admin_notes') or (new_data ? 'admin_notes'))
  ) then
    raise exception 'internal notes leaked into the candidate timeline';
  end if;

  reset role;

  -- Candidate notifications are idempotent and carry no financial detail. They
  -- belong to the candidate, so the count is taken as the database owner.
  select count(*) into v_notifications from public.candidate_notifications
  where application_id = admissions_lifecycle_app_id;
  if v_notifications < 4 then
    raise exception 'expected at least 4 candidate notifications, found %', v_notifications;
  end if;

  if (select count(distinct dedupe_key) from public.candidate_notifications where application_id = admissions_lifecycle_app_id)
     <> v_notifications then
    raise exception 'duplicate candidate notifications were emitted';
  end if;

  if exists (
    select 1 from public.candidate_notifications
    where application_id = admissions_lifecycle_app_id
      and (title ~* 'montant|gnf|matricule|moyenne')
  ) then
    raise exception 'candidate notification exposes sensitive data';
  end if;

  raise notice 'admissions_lifecycle_assertions: OK (matricule=%, events=%, notifications=%)',
    v_matricule, v_events, v_notifications;
end $$;

-- ===========================================================================
-- 7. Candidate auth isolation: cross-candidate, cross-application, Storage
-- ===========================================================================
-- These controls run after the lifecycle block. They prove that the JWT
-- owner APIs can only reach their own rows and objects: the same constraints
-- the routes rely on (RLS + Storage policies + the submission RPC).
do $$
declare
  candidate_one  constant uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
  candidate_two  constant uuid := 'aaaaaaaa-0000-4000-8000-000000000007';
  foreign_app_id constant uuid := 'aaaaaaaa-0000-4000-8000-000000000012';
  resubmit_app_id constant uuid := 'aaaaaaaa-0000-4000-8000-000000000011';
  foreign_doc_id constant uuid := 'eeeeeeee-0000-4000-8000-000000000003';
  resubmit_doc_id constant uuid := 'eeeeeeee-0000-4000-8000-000000000002';
  v_count bigint;
  v_rows integer;
  v_status text;
  v_error text;
  v_result jsonb;
begin
  reset role;
  perform set_config('request.jwt.claim.sub', candidate_one::text, true);
  set local role authenticated;

  -- Candidate 1 must not see candidate 2's application.
  select count(*) into v_count from public.applications where id = foreign_app_id;
  if v_count <> 0 then
    raise exception 'cross-candidate application is readable';
  end if;

  -- Candidate 1 must see all three of their own applications:
  -- two in school A (including the second accepted application) and one in school B.
  select count(*) into v_count from public.applications where candidate_id = candidate_one;
  if v_count <> 3 then
    raise exception 'candidate 1 sees % of their applications instead of 3', v_count;
  end if;

  -- A foreign update touches zero rows and cannot change the row.
  update public.applications set form_data = '{"nom":"Forge"}'::jsonb where id = foreign_app_id;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'cross-candidate application update affected % rows', v_rows;
  end if;

  -- Candidate 2's document is invisible, and cannot be mutated or deleted.
  select count(*) into v_count from public.application_documents where id = foreign_doc_id;
  if v_count <> 0 then
    raise exception 'cross-candidate document is readable';
  end if;

  update public.application_documents set document_type = 'forged' where id = foreign_doc_id;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'cross-candidate document update affected % rows', v_rows;
  end if;

  delete from public.application_documents where id = foreign_doc_id;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'cross-candidate document delete affected % rows', v_rows;
  end if;

  -- The submission RPC refuses another candidate's application.
  begin
    perform public.submit_candidate_application(foreign_app_id, null, gen_random_uuid());
    raise exception 'REFUSED_FOREIGN_SUBMISSION' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_FOREIGN_SUBMISSION%' then
      raise exception 'cross-candidate submission is possible';
    end if;
    if v_error not like '%not your application%' then
      raise exception 'cross-candidate submission must be refused by ownership, got %', v_error;
    end if;
  end;

  -- Storage: candidate 1 cannot read candidate 2's object.
  select count(*) into v_count
  from storage.objects
  where bucket_id = 'admission-documents'
    and name like candidate_two::text || '/%';
  if v_count <> 0 then
    raise exception 'cross-candidate storage object is readable';
  end if;

  -- Storage: cannot insert under another candidate's prefix.
  begin
    insert into storage.objects (bucket_id, name)
    values ('admission-documents', candidate_two::text || '/' || foreign_app_id::text || '/forged.pdf');
    raise exception 'REFUSED_FOREIGN_STORAGE_INSERT' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_FOREIGN_STORAGE_INSERT%' then
      raise exception 'cross-candidate storage upload is possible';
    end if;
  end;

  -- Storage: cannot insert under own prefix but a foreign application id.
  begin
    insert into storage.objects (bucket_id, name)
    values ('admission-documents', candidate_one::text || '/' || foreign_app_id::text || '/forged.pdf');
    raise exception 'REFUSED_CROSS_APPLICATION_STORAGE_INSERT' using errcode = 'P0001';
  exception when others then
    get stacked diagnostics v_error = message_text;
    if v_error like 'REFUSED_CROSS_APPLICATION_STORAGE_INSERT%' then
      raise exception 'cross-application storage upload is possible';
    end if;
  end;

  -- Storage: the owner may upload and delete on their additional-docs request.
  insert into storage.objects (bucket_id, name)
  values ('admission-documents', candidate_one::text || '/' || resubmit_app_id::text || '/additional.pdf');
  delete from storage.objects
  where bucket_id = 'admission-documents'
    and name = candidate_one::text || '/' || resubmit_app_id::text || '/additional.pdf';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'the owner could not remove their own storage object (% rows)', v_rows;
  end if;

  -- Resubmission after an additional-documents request is allowed and keeps
  -- the server-stamped submission instant.
  v_result := public.submit_candidate_application(resubmit_app_id, null, gen_random_uuid());
  if (v_result ->> 'status') <> 'submitted' then
    raise exception 'resubmission did not reach submitted (status=%)', v_result ->> 'status';
  end if;
  select status into v_status from public.applications where id = resubmit_app_id;
  if v_status is distinct from 'submitted' then
    raise exception 'resubmission did not persist (status=%)', v_status;
  end if;
  if (select submitted_at from public.applications where id = resubmit_app_id) is null then
    raise exception 'resubmission did not stamp submitted_at';
  end if;

  reset role;

  -- The bucket stays private and bounded.
  if not exists (
    select 1 from storage.buckets
    where id = 'admission-documents' and public = false and file_size_limit = 10485760
  ) then
    raise exception 'the admission-documents bucket is not private and bounded';
  end if;

  -- A candidate cannot read a historical password hash through PostgREST.
  if has_column_privilege('authenticated', 'public.candidates', 'password_hash', 'SELECT') then
    raise exception 'authenticated can still read candidates.password_hash';
  end if;

  -- No open insert policy remains on candidate notifications.
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'candidate_notifications'
      and cmd = 'INSERT'
  ) then
    raise exception 'candidate notifications still expose an insert policy';
  end if;

  raise notice 'candidate_auth_isolation_assertions: OK';
end $$;
