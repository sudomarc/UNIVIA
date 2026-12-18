-- UNIVIA — Lien compte ↔ étudiant pour le portail étudiant (#203).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- L'association est créée par l'établissement (service_role / parcours
-- institutionnel), jamais par l'étudiant lui-même : aucun insert
-- authenticated. Un compte = un étudiant actif, un étudiant = un compte
-- actif, dans un seul tenant. Révocation tracée, identité du lien
-- immuable.

begin;

create table if not exists public.student_account_links (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'revoked')),
  linked_by uuid references auth.users(id) on delete set null,
  linked_at timestamptz not null default now(),
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revocation_reason text
    check (revocation_reason is null
      or length(btrim(revocation_reason)) between 3 and 500),
  check (status <> 'revoked'
    or (revoked_at is not null and revocation_reason is not null))
);

create unique index if not exists student_account_links_active_user_idx
  on public.student_account_links (user_id) where status = 'active';
create unique index if not exists student_account_links_active_student_idx
  on public.student_account_links (student_id) where status = 'active';
create index if not exists student_account_links_school_idx
  on public.student_account_links (school_id, status);

-- Le lien ne peut pas croiser les tenants : l'étudiant doit appartenir
-- à l'établissement du lien.
create or replace function private.check_student_account_link_tenant()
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
    raise exception 'student_account_link_tenant_mismatch';
  end if;
  if tg_op = 'UPDATE' and (
    new.school_id is distinct from old.school_id
    or new.student_id is distinct from old.student_id
    or new.user_id is distinct from old.user_id
  ) then
    raise exception 'student_account_link_immutable';
  end if;
  return new;
end;
$$;

drop trigger if exists student_account_links_tenant_guard
  on public.student_account_links;
create trigger student_account_links_tenant_guard
  before insert or update on public.student_account_links
  for each row execute function private.check_student_account_link_tenant();

alter table public.student_account_links enable row level security;
revoke all on public.student_account_links from anon, authenticated;
grant select on public.student_account_links to authenticated;
grant all on public.student_account_links to service_role;

-- Lecture seule de son propre lien actif ; création/révocation réservées
-- au parcours institutionnel serveur (service_role).
drop policy if exists "student reads own active link"
  on public.student_account_links;
create policy "student reads own active link"
  on public.student_account_links
  for select to authenticated
  using (user_id = (select auth.uid()) and status = 'active');

commit;
