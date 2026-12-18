-- UNIVIA — Moteur demandes/approbations et boîte d'actions (#533).
-- Migration additive. NON appliquée en Production : application
-- uniquement après autorisation explicite, sauvegarde vérifiée, plan
-- de retour et revue humaine (#130). Notée au runbook Production.
--
-- Chaque rôle agit au lieu de regarder un dashboard : une demande
-- (attestation, justificatif, paiement déclaré, congé, bourse…)
-- est routée vers le rôle traitant, décidée avec motif si refus,
-- et chaque transition est journalisée en append-only. Isolation
-- tenant par RLS : le demandeur ne voit que ses demandes, le rôle
-- traitant ne voit que sa file dans son établissement.

begin;

create table if not exists public.action_requests (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  type text not null check (length(btrim(type)) between 3 and 60),
  status text not null default 'pending'
    check (status in ('pending', 'in_review', 'approved', 'rejected', 'completed', 'cancelled')),
  requester_user_id uuid not null references auth.users(id) on delete restrict,
  requester_role text not null
    check (requester_role in ('director', 'admin', 'accountant', 'registrar', 'teacher', 'admissions', 'attendance_agent', 'student', 'candidate', 'guardian')),
  handler_role text not null
    check (handler_role in ('director', 'admin', 'accountant', 'registrar', 'teacher', 'admissions', 'attendance_agent')),
  student_id uuid references public.students(id) on delete restrict,
  title text not null check (length(btrim(title)) between 3 and 160),
  details text not null check (length(btrim(details)) between 3 and 2000),
  amount_gnf bigint check (amount_gnf is null or amount_gnf > 0),
  attachment_ref text check (attachment_ref is null or length(attachment_ref) <= 300),
  decision_reason text check (decision_reason is null or length(btrim(decision_reason)) between 3 and 500),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  idempotency_key text not null check (length(idempotency_key) between 8 and 128),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'rejected' or decision_reason is not null),
  check (status not in ('approved', 'rejected', 'completed') or decided_at is not null)
);

create unique index if not exists action_requests_id_school_uidx
  on public.action_requests (id, school_id);
create unique index if not exists action_requests_idempotency_uidx
  on public.action_requests (school_id, requester_user_id, idempotency_key);
create index if not exists action_requests_inbox_idx
  on public.action_requests (school_id, handler_role, status, created_at)
  where status in ('pending', 'in_review');
create index if not exists action_requests_requester_idx
  on public.action_requests (school_id, requester_user_id, created_at desc);

create table if not exists public.action_request_events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  request_id uuid not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_role text not null,
  from_status text,
  to_status text not null,
  reason text check (reason is null or length(btrim(reason)) between 3 and 500),
  created_at timestamptz not null default now(),
  constraint action_request_events_request_school_fk
    foreign key (request_id, school_id)
    references public.action_requests (id, school_id)
    on delete restrict
);

create index if not exists action_request_events_request_idx
  on public.action_request_events (school_id, request_id, created_at);

alter table public.action_requests enable row level security;
alter table public.action_request_events enable row level security;
revoke all on public.action_requests from anon, authenticated;
revoke all on public.action_request_events from anon, authenticated;
grant select, insert, update on public.action_requests to authenticated;
grant select, insert on public.action_request_events to authenticated;
grant all on public.action_requests to service_role;
grant all on public.action_request_events to service_role;

-- Lecture : ses propres demandes, ou la file de son rôle dans son tenant.
drop policy if exists "action requests read own or handler queue" on public.action_requests;
create policy "action requests read own or handler queue"
  on public.action_requests
  for select to authenticated
  using (
    requester_user_id = (select auth.uid())
    or (
      school_id = (select private.current_school_id())
      and ((select private.current_school_role()) = handler_role
        or (select private.current_school_role()) = 'admin')
    )
  );

-- Création : uniquement pour soi-même.
drop policy if exists "action requests insert own" on public.action_requests;
create policy "action requests insert own"
  on public.action_requests
  for insert to authenticated
  with check (requester_user_id = (select auth.uid()));

-- Décision : rôle traitant du tenant, ou annulation par le demandeur.
drop policy if exists "action requests update handler or requester" on public.action_requests;
create policy "action requests update handler or requester"
  on public.action_requests
  for update to authenticated
  using (
    requester_user_id = (select auth.uid())
    or (
      school_id = (select private.current_school_id())
      and ((select private.current_school_role()) = handler_role
        or (select private.current_school_role()) = 'admin')
    )
  )
  with check (
    requester_user_id = (select auth.uid())
    or (
      school_id = (select private.current_school_id())
      and ((select private.current_school_role()) = handler_role
        or (select private.current_school_role()) = 'admin')
    )
  );

-- Journal append-only : lecture alignée sur la demande, jamais de
-- mise à jour ni suppression pour les rôles clients.
drop policy if exists "action request events read with request" on public.action_request_events;
create policy "action request events read with request"
  on public.action_request_events
  for select to authenticated
  using (
    exists (
      select 1 from public.action_requests r
      where r.id = request_id
        and r.school_id = action_request_events.school_id
        and (
          r.requester_user_id = (select auth.uid())
          or (
            r.school_id = (select private.current_school_id())
            and ((select private.current_school_role()) = r.handler_role
              or (select private.current_school_role()) = 'admin')
          )
        )
    )
  );

drop policy if exists "action request events insert actor" on public.action_request_events;
create policy "action request events insert actor"
  on public.action_request_events
  for insert to authenticated
  with check (actor_user_id = (select auth.uid()));

commit;
