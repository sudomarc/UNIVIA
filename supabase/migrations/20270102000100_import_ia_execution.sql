-- Import IA tranche 1 : domaines parents/notes, rollback par lot.
-- Additive. Production uniquement après autorisation explicite,
-- sauvegarde vérifiée et revue humaine.
begin;
alter table public.import_batches drop constraint if exists import_batches_domain_check;
alter table public.import_batches add constraint import_batches_domain_check
  check (domain in ('students','staff','programs','groups','courses','enrollments','guardians','grades'));
alter table public.import_batches drop constraint if exists import_batches_status_check;
alter table public.import_batches add constraint import_batches_status_check
  check (status in ('planned','running','completed','failed','rolled_back'));
alter table public.import_external_mappings drop constraint if exists import_external_mappings_domain_check;
alter table public.import_external_mappings add constraint import_external_mappings_domain_check
  check (domain in ('students','staff','programs','groups','courses','enrollments','guardians','grades'));
alter table public.import_row_journal add column if not exists internal_id uuid;
alter table public.import_row_journal add column if not exists entity_table text
  check (entity_table is null or entity_table in ('students','classes','teachers','courses'));
commit;
