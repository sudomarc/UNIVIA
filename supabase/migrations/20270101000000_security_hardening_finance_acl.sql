-- UNIVIA — Durcissement sécurité Bloc B (#304, #308, #309).
--
-- Constats Production relus en lecture seule le 2026-12-24 (161 tables,
-- toutes RLS, 0 policy de bypass plateforme, payments/expenses comptable seul,
-- 0 privilège structurel authenticated, 0 grant anon) :
--   1. student_credit_usages portait EN PLUS la policy permissive
--      "finance roles manage credit usages" (director/admin/accountant),
--      recréée inconditionnellement par le replay Production de
--      20261221000000 après 20261225000003. Les policies permissives se
--      cumulent en OR : director/admin lisaient/écrivaient le détail
--      individuel d'utilisation de crédit. Suppression ci-dessous ; il ne
--      reste que "accountant manage credit usages".
--   2. cash_closures : l'insert autorisait accountant OU admin alors que
--      la route API exige finance_write (accountant seul). Alignement RLS.
--      La lecture des totaux de clôture (agrégats) reste director/admin/
--      accountant (finance_read).
--   3. scholarship_documents : le WITH CHECK d'insert comparait
--      une tautologie (school_id non qualifié lié à
--      la sous-requête) : un director pouvait rattacher un justificatif de
--      son école à une bourse d'une autre école. Qualification explicite.
--   4. 16 fonctions SECURITY DEFINER avaient un search_path non vide
--      (public, pg_temp / public / non défini). Leurs corps ne référencent
--      que des objets qualifiés ou pg_catalog : passage à search_path = ''.
--   5. Ré-affirmation des révocations structurelles (#308) pour couvrir
--      aussi les tables créées après 20261225000001. Aucun grant DML
--      authenticated légitime n'est retiré, service_role inchangé.
--
-- Migration additive, aucune donnée touchée. Forward-fix uniquement :
-- restaurer l'ancien état réintroduirait les accès ci-dessus.

begin;

-- 1. Détail financier individuel : comptable seul, sans policy OR.
drop policy if exists "finance roles manage credit usages"
  on public.student_credit_usages;

-- 2. Clôture de caisse : écriture comptable seule (aligné finance_write).
drop policy if exists "cash closures insert accountant"
  on public.cash_closures;
create policy "cash closures insert accountant"
  on public.cash_closures
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'accountant'
    and closed_by = (select auth.uid())
  );

-- 3. Justificatifs de bourse : la bourse doit appartenir à la même école
--    que le document (qualification explicite anti-tautologie).
drop policy if exists "director insert scholarship documents"
  on public.scholarship_documents;
create policy "director insert scholarship documents"
  on public.scholarship_documents
  for insert to authenticated
  with check (
    school_id = (select private.current_school_id())
    and (select private.current_school_role()) = 'director'
    and uploaded_by = (select auth.uid())
    and exists (
      select 1 from public.scholarships s
      where s.id = scholarship_documents.scholarship_id
        and s.school_id = scholarship_documents.school_id
    )
  );

-- 4. SECURITY DEFINER : search_path vide sur les fonctions restantes.
do $$
declare
  fn regprocedure;
begin
  foreach fn in array array[
    to_regprocedure('private.check_guardian_link_tenant()'),
    to_regprocedure('private.check_guardian_monthly_report_access()'),
    to_regprocedure('private.check_student_account_link_tenant()'),
    to_regprocedure('private.cleanup_migration_test_checkpoints(uuid)'),
    to_regprocedure('private.compare_schema_snapshots(jsonb,jsonb)'),
    to_regprocedure('private.create_schema_snapshot(text)'),
    to_regprocedure('private.enforce_migration_order()'),
    to_regprocedure('private.prevent_finance_monthly_report_rewrite()'),
    to_regprocedure('private.prevent_guardian_monthly_report_rewrite()'),
    to_regprocedure('private.record_migration_checkpoint(text,text,text,uuid)'),
    to_regprocedure('private.set_migration_safety_mode(boolean)'),
    to_regprocedure('private.validate_migration_dependencies(text[])'),
    to_regprocedure('private.validate_rollback(uuid,text)'),
    to_regprocedure('private.validate_rollback_safety(text)'),
    to_regprocedure('private.verify_schema_expectations(text[],jsonb,text[],text[],text[],text)'),
    to_regprocedure('public.univia_ingest_events(text,jsonb,jsonb)')
  ]
  loop
    if fn is not null then
      execute format('alter function %s set search_path = %L', fn, '');
    end if;
  end loop;
end
$$;

-- 5. Privilèges structurels (#308) : ré-affirmation idempotente.
revoke truncate, references, trigger, maintain
  on all tables in schema public from authenticated;
revoke all privileges on all tables in schema public from anon;
revoke all privileges on all sequences in schema public from anon;
revoke update on all sequences in schema public from authenticated;
revoke execute on all functions in schema public from anon;
revoke all on all tables in schema public from public;
revoke all on all sequences in schema public from public;
revoke all on all functions in schema public from public;
revoke all on all tables in schema private from public;
revoke all on all sequences in schema private from public;
revoke all on all functions in schema private from public;

alter default privileges for role postgres in schema public
  revoke all privileges on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all privileges on sequences from anon;
alter default privileges for role postgres in schema public
  revoke update on sequences from authenticated;
alter default privileges for role postgres
  revoke execute on functions from public;
alter default privileges for role postgres in schema public
  revoke execute on functions from anon, authenticated;

commit;
