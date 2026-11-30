-- Security hardening for legacy import/upsert RPCs.
-- These functions remain SECURITY INVOKER and preserve their existing signatures
-- and ACLs. Fixing search_path prevents caller-controlled schema resolution.
-- The function bodies use explicit public-qualified relations so an empty
-- search_path is safe and deterministic.

create or replace function public.upsert_classe(
  p_nom text,
  p_niveau text,
  p_option text,
  p_departement text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_id uuid;
begin
  select id into v_id
  from public.classes
  where nom = p_nom;

  if v_id is null then
    insert into public.classes (nom, niveau, "option", departement)
    values (p_nom, p_niveau, p_option, p_departement)
    returning id into v_id;
  else
    update public.classes
    set niveau = p_niveau,
        "option" = p_option,
        departement = p_departement
    where id = v_id;
  end if;

  return v_id;
end;
$function$;

create or replace function public.upsert_cours(
  p_nom text,
  p_classe_id uuid,
  p_salle text,
  p_jour_semaine integer,
  p_heure_debut time without time zone,
  p_heure_fin time without time zone
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_id uuid;
begin
  select id into v_id
  from public.courses
  where nom = p_nom
    and classe_id = p_classe_id
    and jour_semaine = p_jour_semaine
    and heure_debut = p_heure_debut;

  if v_id is null then
    insert into public.courses (
      nom, classe_id, salle, jour_semaine, heure_debut, heure_fin
    )
    values (
      p_nom, p_classe_id, p_salle, p_jour_semaine, p_heure_debut, p_heure_fin
    )
    returning id into v_id;
  else
    update public.courses
    set salle = p_salle,
        heure_fin = p_heure_fin
    where id = v_id;
  end if;

  return v_id;
end;
$function$;

create or replace function public.upsert_etudiant(
  p_code_qr text,
  p_nom text,
  p_classe_id uuid
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_id uuid;
begin
  select id into v_id
  from public.students
  where code_qr = p_code_qr;

  if v_id is null then
    insert into public.students (code_qr, nom, classe_id)
    values (p_code_qr, p_nom, p_classe_id)
    returning id into v_id;
  else
    update public.students
    set nom = p_nom,
        classe_id = p_classe_id
    where id = v_id;
  end if;

  return v_id;
end;
$function$;

comment on function public.upsert_classe(text, text, text, text) is
  'Legacy admin upsert. SECURITY INVOKER with an empty search_path and fully-qualified relation names.';
comment on function public.upsert_cours(text, uuid, text, integer, time without time zone, time without time zone) is
  'Legacy admin upsert. SECURITY INVOKER with an empty search_path and fully-qualified relation names.';
comment on function public.upsert_etudiant(text, text, uuid) is
  'Legacy admin upsert. SECURITY INVOKER with an empty search_path and fully-qualified relation names.';
