begin;

-- Le code applicatif connaît le rôle attendance_agent (agent de pointage)
-- depuis #458, mais la contrainte CHECK de school_memberships ne l'incluait
-- pas : impossible de créer un compte agent. Correction additive uniquement.
alter table public.school_memberships
  drop constraint if exists school_memberships_role_check;
alter table public.school_memberships
  add constraint school_memberships_role_check
  check (role = any (array['director','admin','accountant','registrar','admissions','teacher','attendance_agent']));

commit;
