-- UNIVIA — Registre des documents officiels vérifiables (#386).
-- Migration additive. Application Production uniquement après autorisation
-- explicite, sauvegarde vérifiée, plan de retour et revue humaine (#130).
--
-- Référence unique non prédictible, jeton de vérification opaque stocké
-- haché, snapshot immuable, empreinte du PDF, révocation historisée.
-- Décisions métier ouvertes (autorité d'émission, modèles, règles de
-- calcul relevés/PV OPEN-002) : non inventées ici.

begin;

create table if not exists public.official_documents (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid references public.students(id) on delete restrict,
  document_type text not null check (document_type in (
    'attestation_scolarite', 'releve_notes', 'proces_verbal'
  )),
  reference text not null unique
    check (length(btrim(reference)) between 12 and 80),
  verification_token_hash text not null unique
    check (verification_token_hash ~ '^[0-9a-f]{64}$'),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  snapshot jsonb not null,
  status text not null default 'valid' check (status in ('valid', 'revoked')),
  issued_by uuid not null references auth.users(id) on delete restrict,
  issued_at timestamptz not null default now(),
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revocation_reason text
    check (revocation_reason is null
      or length(btrim(revocation_reason)) between 3 and 500),
  supersedes_id uuid references public.official_documents(id) on delete restrict,
  check (status <> 'revoked'
    or (revoked_by is not null and revoked_at is not null
      and revocation_reason is not null))
);

create index if not exists official_documents_school_idx
  on public.official_documents (school_id, issued_at desc);
create index if not exists official_documents_student_idx
  on public.official_documents (student_id) where student_id is not null;

alter table public.official_documents enable row level security;
revoke all on public.official_documents from anon, authenticated;
grant select, insert, update on public.official_documents to authenticated;
grant all on public.official_documents to service_role;

-- Émission/révocation : direction/administration du tenant en attendant
-- la décision métier sur l'autorité par type de document. La vérification
-- publique passe par une route serveur limitée en débit, jamais par RLS anon.
drop policy if exists "leadership manage official documents"
  on public.official_documents;
create policy "leadership manage official documents"
  on public.official_documents
  for all to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin')
  )
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) in ('director', 'admin')
  );

drop policy if exists "registrar read official documents"
  on public.official_documents;
create policy "registrar read official documents"
  on public.official_documents
  for select to authenticated
  using (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'registrar'
  );

-- Snapshot et empreinte immuables ; seule la révocation est permise.
create or replace function private.guard_official_document_immutable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'official_document_not_deletable';
  end if;
  if new.snapshot is distinct from old.snapshot
     or new.content_hash is distinct from old.content_hash
     or new.reference is distinct from old.reference
     or new.verification_token_hash is distinct from old.verification_token_hash
     or new.document_type is distinct from old.document_type
     or new.student_id is distinct from old.student_id then
    raise exception 'official_document_immutable';
  end if;
  if new.status is distinct from old.status
     and not (old.status = 'valid' and new.status = 'revoked') then
    raise exception 'official_document_transition_forbidden';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_official_document_immutable()
  from public, anon, authenticated;

drop trigger if exists official_documents_immutable
  on public.official_documents;
create trigger official_documents_immutable
  before update or delete on public.official_documents
  for each row execute function private.guard_official_document_immutable();

commit;
