-- UNIVIA — Lien parent/tuteur sans compte, WhatsApp/SMS (#591).
-- Migration additive. NON appliquée en Production : application
-- uniquement après autorisation explicite, sauvegarde vérifiée, plan
-- de retour et revue humaine (#130).
--
-- Décision du 2026-12-23 : le parent consulte via un lien personnel
-- expirable et révocable, sans compte, strictement en lecture seule,
-- et uniquement pour son enfant dans son établissement.
--
-- Garanties :
--   * double activation : UNIVIA_GUARDIAN_LINK_PORTAL_ENABLED=true côté
--     serveur ET schools.guardian_link_portal_enabled=true (défaut
--     false) ; désactivée par défaut à tous les niveaux ;
--   * le token n'est jamais stocké en clair : seule son empreinte
--     SHA-256 (token_hash, unique) l'est ; l'aperçu token_preview est
--     dérivé du haché et ne permet pas de reconstruire le token ;
--   * consentement ET validation par l'établissement obligatoires à la
--     création (côté application) ; aucun insert possible par un
--     parent : aucune policy authenticated, aucun auto-rattachement ;
--   * expiration obligatoire ; révocation tracée (par, motif, date) ;
--   * un lien est lié à UN étudiant de UNE école (garde de tenant) ;
--   * aucune membership scolaire n'est créée pour le parent ;
--   * les lectures parent passent par la route API serveur, jamais
--     par PostgREST direct : la table n'est lisible par personne via
--     RLS (service_role uniquement côté serveur).

begin;

-- Activation par établissement, désactivée par défaut (#591).
alter table public.schools
  add column if not exists guardian_link_portal_enabled boolean not null default false;

create table if not exists public.guardian_magic_links (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  -- Empreinte SHA-256 du token (64 hex) ; jamais le token en clair.
  token_hash text not null unique
    check (token_hash ~ '^[0-9a-f]{64}$'),
  token_preview text not null
    check (token_preview ~ '^[0-9a-f]{4,12}$'),
  phone_hint text
    check (phone_hint is null
      or length(btrim(phone_hint)) between 4 and 24),
  status text not null default 'active'
    check (status in ('active', 'revoked')),
  allowed_scopes text[] not null default '{presence}'
    check (allowed_scopes <@ array[
      'presence', 'results_published', 'deadlines', 'communications'
    ]::text[] and cardinality(allowed_scopes) between 1 and 4),
  consent_status text not null default 'not_recorded'
    check (consent_status in ('not_recorded', 'granted', 'refused', 'withdrawn')),
  expires_at timestamptz not null,
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revocation_reason text
    check (revocation_reason is null
      or length(btrim(revocation_reason)) between 3 and 500),
  consent_recorded_by uuid references auth.users(id) on delete set null,
  consent_recorded_at timestamptz,
  validated_by uuid references auth.users(id) on delete set null,
  validated_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  -- Révocation seulement avec trace complète ; un lien actif exige
  -- consentement accordé et validation établissement enregistrées.
  check (status <> 'revoked'
    or (revoked_at is not null and revocation_reason is not null
      and revoked_by is not null)),
  check (status <> 'active'
    or (consent_status = 'granted'
      and consent_recorded_by is not null and consent_recorded_at is not null
      and validated_by is not null and validated_at is not null))
);

create index if not exists guardian_magic_links_school_idx
  on public.guardian_magic_links (school_id, student_id, status);
create index if not exists guardian_magic_links_expiry_idx
  on public.guardian_magic_links (expires_at);

create schema if not exists private;

create or replace function private.check_guardian_magic_link_tenant()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from public.students s
    where s.id = new.student_id and s.school_id = new.school_id
  ) then
    raise exception 'guardian_magic_link_tenant_mismatch';
  end if;
  if tg_op = 'UPDATE' and (
    new.school_id is distinct from old.school_id
    or new.student_id is distinct from old.student_id
  ) then
    raise exception 'guardian_magic_link_immutable';
  end if;
  return new;
end;
$$;

drop trigger if exists guardian_magic_links_tenant_guard on public.guardian_magic_links;
create trigger guardian_magic_links_tenant_guard
  before insert or update on public.guardian_magic_links
  for each row execute function private.check_guardian_magic_link_tenant();

-- Aucun accès direct anon/authenticated : le parent n'a pas de compte,
-- le personnel passe par les routes API serveur (service_role).
alter table public.guardian_magic_links enable row level security;
revoke all on public.guardian_magic_links from anon, authenticated;
-- Ne PAS révoquer l'accès anon à public.schools : le catalogue public
-- des candidatures en dépend (20261223000000, grant select to anon).
grant all on public.guardian_magic_links to service_role;

commit;
