-- UNIVIA — Hub Paramètres : profil public de l'établissement.
-- Validé par Patrick le 2026-12-30. Migration additive et idempotente.
--
-- NON APPLIQUÉE EN PRODUCTION : application uniquement après sauvegarde
-- vérifiée, plan de retour, revue humaine et autorisation explicite de
-- Patrick. Tant qu'elle n'est pas appliquée, l'API du hub renvoie les
-- champs de contact à null et PATCH /settings/profile répond 503
-- « profil_migration_requise » (aucun faux succès).
--
-- Périmètre : colonnes de contact nullable sur schools + policy UPDATE
-- director/admin sur sa propre école. Le slug, le statut et is_demo
-- restent hors de portée du tenant (grant colonne par colonne).

begin;

alter table public.schools
  add column if not exists contact_email text
    check (contact_email is null
      or (length(btrim(contact_email)) between 3 and 254
          and contact_email like '%@%.%')),
  add column if not exists phone text
    check (phone is null or length(btrim(phone)) between 6 and 32),
  add column if not exists address text
    check (address is null or length(btrim(address)) between 1 and 300),
  add column if not exists website text
    check (website is null
      or (length(btrim(website)) between 4 and 300
          and website ~ '^https?://')),
  add column if not exists logo_url text
    check (logo_url is null
      or (length(btrim(logo_url)) between 4 and 500
          and logo_url ~ '^https?://'));

alter table public.schools enable row level security;

-- Écriture tenant limitée aux colonnes du profil : même avec la policy
-- ci-dessous, un director/admin ne peut toucher ni slug, ni status,
-- ni is_demo via PostgREST direct.
revoke update on public.schools from public, anon, authenticated;
grant update (name, contact_email, phone, address, website, logo_url, updated_at)
  on public.schools to authenticated;

drop policy if exists "school leadership update own school profile"
  on public.schools;
create policy "school leadership update own school profile"
  on public.schools
  for update to authenticated
  using (
    id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin')
  )
  with check (
    id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin')
  );

commit;
