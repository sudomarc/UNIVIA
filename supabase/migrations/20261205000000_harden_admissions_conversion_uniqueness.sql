-- UNIVIA — Renforcer l'unicité de la conversion candidat vers étudiant.
-- Une candidature acceptée ne peut donner naissance qu'à un seul dossier
-- étudiant par établissement, même en cas de requêtes concurrentes ou de
-- candidatures multiples du même candidat.
-- Additive migration: ne réécrit pas une migration déjà appliquée.
-- À appliquer après 20261211000000_admissions_workflow.sql
-- et 20261202120000_student_matricule_qr_lifecycle.sql.

begin;

-- 1. Lien candidat -> dossier etudeant et unicite par candidat.
alter table public.students
  add column if not exists candidate_id uuid
    references public.candidates(id) on delete restrict;

comment on column public.students.candidate_id is
  'Candidature a lorigine du dossier etudiant. Un candidat ne peut etre converti quune fois par etablissement.';

create unique index if not exists students_school_candidate_unique
  on public.students (school_id, candidate_id)
  where candidate_id is not null;

-- 2. Conversion idempotente et protegee contre les doublons inter-candidatures.
-- Le verrou d'unicite sur (school_id, candidate_id) germe le cas concurrent:
-- l'insertion perdante reprend le dossier etudiant deja cree.
create or replace function public.convert_application_to_student(
  p_application_id uuid,
  p_classe_id uuid,
  p_curriculum_version_id uuid,
  p_correlation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications%rowtype;
  v_program public.admission_programs%rowtype;
  v_candidate public.candidates%rowtype;
  v_school public.schools%rowtype;
  v_class public.classes%rowtype;
  v_role text;
  v_student_id uuid;
  v_matricule text;
  v_enrollment_id uuid;
  v_enrollment_number text;
  v_names text[];
  v_required jsonb;
  v_doc jsonb;
  v_code text;
  v_existing_student_id uuid;
  v_existing_matricule text;
  v_existing_enrollment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select * into v_application
  from public.applications
  where id = p_application_id
  for update;
  if not found then
    raise exception 'application not found' using errcode = 'P0002';
  end if;

  v_role := coalesce(
    (select private.current_school_role()),
    case when (select private.is_platform_admin()) then 'director' else 'unknown' end
  );
  if v_role not in ('director', 'admin', 'registrar') then
    raise exception 'scolarity permission required' using errcode = '42501';
  end if;
  if not (select private.is_platform_admin())
     and v_application.school_id is distinct from (select private.current_school_id()) then
    raise exception 'application outside current school' using errcode = '42501';
  end if;

  -- Idempotence sur la meme candidature: retour immediat si dejà convertie.
  if v_application.converted_student_id is not null then
    select s.matricule into v_matricule
    from public.students s where s.id = v_application.converted_student_id;
    select e.id into v_existing_enrollment_id
    from public.administrative_enrollments e
    where e.student_id = v_application.converted_student_id
      and e.school_id = v_application.school_id
    order by e.enrolled_at asc limit 1;
    return jsonb_build_object(
      'application_id', v_application.id,
      'student_id', v_application.converted_student_id,
      'matricule', v_matricule,
      'administrative_enrollment_id', v_existing_enrollment_id,
      'idempotent', true
    );
  end if;

  -- Unicite par candidat: ce candidat a-t-il deja un dossier etudiant dans
  -- cet etablissement (via une autre candidature)? Le retour est idempotent.
  select s.id, s.matricule into v_existing_student_id, v_existing_matricule
  from public.students s
  where s.school_id = v_application.school_id
    and s.candidate_id = v_application.candidate_id
    and s.candidate_id is not null
  limit 1;

  if v_existing_student_id is not null then
    select e.id into v_existing_enrollment_id
    from public.administrative_enrollments e
    where e.student_id = v_existing_student_id
      and e.school_id = v_application.school_id
    order by e.enrolled_at asc limit 1;
    update public.applications
    set status = 'converted',
        converted_student_id = v_existing_student_id,
        converted_at = now(),
        updated_at = now()
    where id = v_application.id;
    return jsonb_build_object(
      'application_id', v_application.id,
      'student_id', v_existing_student_id,
      'matricule', v_existing_matricule,
      'administrative_enrollment_id', v_existing_enrollment_id,
      'idempotent', true
    );
  end if;

  if v_application.status <> 'accepted' then
    raise exception 'only an accepted application can be converted' using errcode = '22023';
  end if;
  if v_application.decided_by is null or v_application.decided_at is null then
    raise exception 'official decision required before conversion' using errcode = '22023';
  end if;

  select * into v_program from public.admission_programs where id = v_application.admission_program_id;
  select * into v_candidate from public.candidates where id = v_application.candidate_id;
  select * into v_school from public.schools where id = v_application.school_id;
  if v_program.id is null or v_candidate.id is null or v_school.id is null then
    raise exception 'conversion source not found' using errcode = 'P0002';
  end if;

  select * into v_class from public.classes
  where id = p_classe_id and school_id = v_application.school_id;
  if v_class.id is null then
    raise exception 'class outside school' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.curriculum_versions cv
    where cv.id = p_curriculum_version_id
      and cv.school_id = v_application.school_id
      and cv.program_id = v_program.program_id
      and cv.academic_year_id = v_program.academic_year_id
  ) then
    raise exception 'curriculum does not match application program/year' using errcode = '22023';
  end if;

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

  v_names := regexp_match(v_candidate.full_name, '^(.*\S)\s+(\S+)$');

  begin
    insert into public.students (
      school_id, nom, prenom, classe_id, email, telephone, is_demo, candidate_id
    ) values (
      v_application.school_id,
      case when v_names is null then v_candidate.full_name else v_names[2] end,
      case when v_names is null then null else v_names[1] end,
      p_classe_id,
      v_candidate.email,
      v_candidate.phone,
      coalesce(v_school.is_demo, false),
      v_candidate.id
    )
    returning id, matricule into v_student_id, v_matricule;
  exception when unique_violation then
    -- Conversion concurrente pour le meme candidat: retourne le dossier existant.
    select s.id, s.matricule into v_student_id, v_matricule
    from public.students s
    where s.school_id = v_application.school_id
      and s.candidate_id = v_application.candidate_id
    limit 1;
    select e.id into v_existing_enrollment_id
    from public.administrative_enrollments e
    where e.student_id = v_student_id
      and e.school_id = v_application.school_id
    order by e.enrolled_at asc limit 1;
    update public.applications
    set status = 'converted',
        converted_student_id = v_student_id,
        converted_at = now(),
        updated_at = now()
    where id = v_application.id;
    return jsonb_build_object(
      'application_id', v_application.id,
      'student_id', v_student_id,
      'matricule', v_matricule,
      'administrative_enrollment_id', v_existing_enrollment_id,
      'idempotent', true
    );
  end;

  v_enrollment_number := 'ADM-' ||
    regexp_replace(coalesce(v_program.academic_year_id::text, 'ANNEE'), '[^0-9A-Za-z]', '', 'g') || '-' ||
    regexp_replace(v_application.reference, '[^0-9A-Za-z-]', '', 'g');

  insert into public.administrative_enrollments (
    school_id, student_id, program_id, academic_year_id,
    curriculum_version_id, enrollment_number, status, validated_at, validated_by
  ) values (
    v_application.school_id, v_student_id, v_program.program_id, v_program.academic_year_id,
    p_curriculum_version_id, v_enrollment_number, 'active', now(), auth.uid()
  )
  returning id into v_enrollment_id;

  perform set_config('univia.admission_reason', 'Conversion validee par la scolarite', true);
  perform set_config('univia.correlation_id', coalesce(p_correlation_id::text, ''), true);
  perform set_config('univia.document_ids', '', true);

  update public.applications
  set status = 'converted',
      converted_student_id = v_student_id,
      converted_at = now(),
      updated_at = now()
  where id = v_application.id;

  return jsonb_build_object(
    'application_id', v_application.id,
    'student_id', v_student_id,
    'matricule', v_matricule,
    'administrative_enrollment_id', v_enrollment_id,
    'enrollment_number', v_enrollment_number,
    'idempotent', false
  );
end;
$$;

revoke all on function public.convert_application_to_student(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.convert_application_to_student(uuid, uuid, uuid, uuid) to authenticated;

commit;
