-- UNIVIA — Liens parent/tuteur dormants, consentement et révocation (#204).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- CONDITIONNEL : le portail parent ne s'active pas sans demande
-- institutionnelle et validation des règles d'association, consentement
-- et majorité. Ce schéma prépare le modèle sans l'activer : aucun insert
-- authenticated (pas d'auto-rattachement), aucune membership scolaire
-- créée pour le parent, activation impossible sans validation
-- institutionnelle ET consentement enregistré. Plusieurs étudiants du
-- même établissement sont possibles ; aucun croisement de tenant.

begin;

create table if not exists public.guardian_links (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  guardian_user_id uuid not null references auth.users(id) on delete restrict,
  relationship text
    check (relationship is null
      or length(btrim(relationship)) between 2 and 80),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'revoked')),
  consent_status text not null default 'not_recorded'
    check (consent_status in ('not_recorded', 'granted', 'refused', 'withdrawn')),
  allowed_scopes text[] not null default '{}'
    check (allowed_scopes <@ array[
      'presence', 'results_published', 'deadlines', 'communications'
    ]::text[]),
  validated_by uuid references auth.users(id) on delete set null,
  validated_at timestamptz,
  consent_recorded_by uuid references auth.users(id) on delete set null,
  consent_recorded_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revocation_reason text
    check (revocation_reason is null
      or length(btrim(revocation_reason)) between 3 and 500),
  created_at timestamptz not null default now(),
  -- Actif seulement si l'établissement a validé et le consentement est
  -- enregistré comme accordé ; révoqué seulement avec trace complète.
  check (status <> 'active'
    or (validated_by is not null and validated_at is not null
      and consent_status = 'granted'
      and consent_recorded_by is not null
      and consent_recorded_at is not null)),
  check (status <> 'revoked'
    or (revoked_at is not null and revocation_reason is not null))
);

create unique index if not exists guardian_links_active_pair_idx
  on public.guardian_links (guardian_user_id, student_id)
  where status = 'active';
create index if not exists guardian_links_school_idx
  on public.guardian_links (school_id, status);
create index if not exists guardian_links_guardian_idx
  on public.guardian_links (guardian_user_id, status);

create or replace function private.check_guardian_link_tenant()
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
    raise exception 'guardian_link_tenant_mismatch';
  end if;
  if tg_op = 'UPDATE' and (
    new.school_id is distinct from old.school_id
    or new.student_id is distinct from old.student_id
    or new.guardian_user_id is distinct from old.guardian_user_id
  ) then
    raise exception 'guardian_link_immutable';
  end if;
  return new;
end;
$$;

drop trigger if exists guardian_links_tenant_guard on public.guardian_links;
create trigger guardian_links_tenant_guard
  before insert or update on public.guardian_links
  for each row execute function private.check_guardian_link_tenant();

alter table public.guardian_links enable row level security;
revoke all on public.guardian_links from anon, authenticated;
grant select on public.guardian_links to authenticated;
grant all on public.guardian_links to service_role;

-- Lecture seule de ses propres liens ; création/validation/révocation
-- réservées au parcours institutionnel serveur. Le lien ne crée aucune
-- membership : le parent n'est membre d'aucune école.
drop policy if exists "guardian reads own links" on public.guardian_links;
create policy "guardian reads own links"
  on public.guardian_links
  for select to authenticated
  using (guardian_user_id = (select auth.uid()));

commit;
