-- UNIVIA — Correctifs du cycle candidat : catalogue public, reprise après
-- demande de pièces, isolation Storage et colonnes candidates sensibles.
--
-- Migration additive. Elle ne réécrit aucune migration déjà appliquée et ne
-- provisionne aucune ressource distante par elle-même. L'application en
-- Production reste soumise à l'autorisation, à la sauvegarde et à la revue
-- humaine décrites dans AGENTS.md.
begin;

-- ---------------------------------------------------------------------------
-- 1. Catalogue public des admissions
-- ---------------------------------------------------------------------------
-- La route publique /api/admissions/programs interroge Supabase avec la clé
-- anon. Les migrations fondatrices révoquaient explicitement SELECT à anon,
-- donc la policy RLS existante ne suffisait pas : PostgREST renvoyait
-- "permission denied". Les policies ci-dessous limitent anon aux seuls
-- programmes publiés et ouverts, et aux référentiels nécessaires à leur
-- affichage.
grant usage on schema public to anon;
grant select on public.admission_programs, public.programs,
  public.academic_years, public.schools to anon;

drop policy if exists "public read published admission programs" on public.admission_programs;
create policy "public read published admission programs" on public.admission_programs
  for select to anon, authenticated
  using (
    is_published = true
    and (application_opens_at is null or application_opens_at <= now())
    and (application_closes_at is null or application_closes_at >= now())
  );

drop policy if exists "public read programs for open admissions" on public.programs;
create policy "public read programs for open admissions" on public.programs
  for select to anon
  using (
    is_active
    and exists (
      select 1
      from public.admission_programs ap
      where ap.program_id = public.programs.id
        and ap.school_id = public.programs.school_id
        and ap.is_published = true
        and (ap.application_opens_at is null or ap.application_opens_at <= now())
        and (ap.application_closes_at is null or ap.application_closes_at >= now())
    )
  );

drop policy if exists "public read academic years for open admissions" on public.academic_years;
create policy "public read academic years for open admissions" on public.academic_years
  for select to anon
  using (
    exists (
      select 1
      from public.admission_programs ap
      where ap.academic_year_id = public.academic_years.id
        and ap.school_id = public.academic_years.school_id
        and ap.is_published = true
        and (ap.application_opens_at is null or ap.application_opens_at <= now())
        and (ap.application_closes_at is null or ap.application_closes_at >= now())
    )
  );

drop policy if exists "public read schools for open admissions" on public.schools;
create policy "public read schools for open admissions" on public.schools
  for select to anon
  using (
    status = 'active'
    and exists (
      select 1
      from public.admission_programs ap
      where ap.school_id = public.schools.id
        and ap.is_published = true
        and (ap.application_opens_at is null or ap.application_opens_at <= now())
        and (ap.application_closes_at is null or ap.application_closes_at >= now())
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Comptage agrégé des candidatures sans élargir la RLS candidate
-- ---------------------------------------------------------------------------
-- Le plafond `admission_programs.max_applications` est global au programme.
-- Avec le JWT candidat, la RLS ne laisse voir que ses propres candidatures :
-- le comptage était donc faux. Cette fonction SECURITY DEFINER renvoie
-- uniquement l'agrégat, pour un programme publié et ouvert.
create or replace function public.count_active_program_applications(p_admission_program_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::bigint
  from public.applications a
  join public.admission_programs ap on ap.id = a.admission_program_id
  where a.admission_program_id = p_admission_program_id
    and a.status in ('submitted', 'under_review', 'additional_docs_requested')
    and ap.is_published = true
    and (ap.application_opens_at is null or ap.application_opens_at <= now())
    and (ap.application_closes_at is null or ap.application_closes_at >= now())
$$;

revoke all on function public.count_active_program_applications(uuid) from public, anon;
grant execute on function public.count_active_program_applications(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Reprise d'une candidature après demande de pièces
-- ---------------------------------------------------------------------------
-- La matrice de transition autorise `additional_docs_requested -> submitted`
-- mais la RPC de soumission refusait tout statut autre que `draft`, ce qui
-- rendait la reprise impossible depuis le portail. Le trigger serveur impose
-- `submitted_at` ; le client ne peut ni le fournir ni le falsifier.
create or replace function public.submit_candidate_application(
  p_application_id uuid,
  p_form_data jsonb default null,
  p_correlation_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications%rowtype;
  v_program public.admission_programs%rowtype;
  v_candidate_id uuid;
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

  v_candidate_id := v_application.candidate_id;
  if v_candidate_id is distinct from auth.uid() then
    raise exception 'not your application' using errcode = '42501';
  end if;

  if v_application.status not in ('draft', 'additional_docs_requested') then
    raise exception 'only a draft or an application awaiting documents can be submitted' using errcode = '22023';
  end if;

  select * into v_program
  from public.admission_programs
  where id = v_application.admission_program_id;
  if v_program.id is null then
    raise exception 'admission program not found' using errcode = 'P0002';
  end if;

  if not coalesce(v_program.is_published, false) then
    raise exception 'admission program is not published' using errcode = '22023';
  end if;
  if v_program.application_opens_at is not null
     and v_program.application_opens_at > now() then
    raise exception 'application window is not open yet' using errcode = '22023';
  end if;
  if v_program.application_closes_at is not null
     and v_program.application_closes_at < now() then
    raise exception 'application window is closed' using errcode = '22023';
  end if;

  -- A candidate may hold only one live application per admission program.
  if exists (
    select 1 from public.applications other
    where other.candidate_id = v_candidate_id
      and other.admission_program_id = v_application.admission_program_id
      and other.id <> v_application.id
      and other.status in ('draft', 'submitted', 'under_review', 'additional_docs_requested')
  ) then
    raise exception 'another application is already in progress' using errcode = '22023';
  end if;

  perform set_config('univia.correlation_id', coalesce(p_correlation_id::text, ''), true);

  update public.applications
  set form_data = coalesce(p_form_data, form_data),
      status = 'submitted',
      submitted_at = coalesce(submitted_at, now()),
      updated_at = now()
  where id = v_application.id
  returning * into v_application;

  return jsonb_build_object(
    'application_id', v_application.id,
    'reference', v_application.reference,
    'status', v_application.status,
    'submitted_at', v_application.submitted_at
  );
end;
$$;

revoke all on function public.submit_candidate_application(uuid, jsonb, uuid) from public, anon;
grant execute on function public.submit_candidate_application(uuid, jsonb, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Storage des pièces : reprise après demande de pièces
-- ---------------------------------------------------------------------------
-- La policy la plus récente (20261216000000) limitait l'upload et la
-- suppression à `draft`/`submitted`, alors que l'API et l'interface permettent
-- désormais `additional_docs_requested`.
drop policy if exists "candidates upload own admission documents" on storage.objects;
create policy "candidates upload own admission documents" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'admission-documents'
    and array_length(storage.foldername(name), 1) >= 3
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.applications a
      where a.id::text = (storage.foldername(name))[2]
        and a.candidate_id = (select auth.uid())
        and a.status in ('draft', 'submitted', 'additional_docs_requested')
    )
  );

drop policy if exists "candidates read own admission documents" on storage.objects;
create policy "candidates read own admission documents" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'admission-documents'
    and array_length(storage.foldername(name), 1) >= 3
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.applications a
      where a.id::text = (storage.foldername(name))[2]
        and a.candidate_id = (select auth.uid())
    )
  );

drop policy if exists "candidates delete own admission documents" on storage.objects;
create policy "candidates delete own admission documents" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'admission-documents'
    and array_length(storage.foldername(name), 1) >= 3
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.applications a
      where a.id::text = (storage.foldername(name))[2]
        and a.candidate_id = (select auth.uid())
        and a.status in ('draft', 'submitted', 'additional_docs_requested')
    )
  );

-- Le bucket doit rester privé, borné et limité aux formats annoncés.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'admission-documents', 'admission-documents', false, 10485760,
  array['application/pdf','image/jpeg','image/png','image/webp','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- 5. Colonnes candidates sensibles et notifications
-- ---------------------------------------------------------------------------
-- Supabase Auth est l'unique gestionnaire des secrets. Un candidat ne doit
-- jamais pouvoir lire un hash historique, écrire un mot de passe, ni modifier
-- son e-mail de confirmation ou son statut d'activation via PostgREST.
revoke all on public.candidates from authenticated;
grant select (
  id, email, full_name, phone, date_of_birth, nationality,
  created_at, updated_at, email_confirmed_at, last_sign_in_at, is_active
) on public.candidates to authenticated;
grant update (full_name, phone, date_of_birth, nationality)
  on public.candidates to authenticated;

drop policy if exists "candidates insert own" on public.candidates;

-- Les notifications sont écrites par les fonctions SECURITY DEFINER. La policy
-- d'insertion ouverte à tout compte authentifié permettait de forger une
-- notification pour n'importe quel candidat.
drop policy if exists "system insert candidate notifications" on public.candidate_notifications;
revoke all on public.candidate_notifications from authenticated;
-- All notification columns are candidate-facing; RLS still limits rows to the
-- owner. Table-level SELECT keeps the exact count used by pagination working.
grant select on public.candidate_notifications to authenticated;
grant update (is_read, read_at) on public.candidate_notifications to authenticated;

commit;
