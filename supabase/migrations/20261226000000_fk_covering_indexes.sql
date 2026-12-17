-- UNIVIA — Index couvrants pour les clés étrangères signalées par
-- l'advisor Performance Supabase (#325, constat Production 2026-12-02 :
-- 17 FK sans index couvrant).
--
-- Périmètre volontairement limité :
-- - Ajout d'index uniquement. Aucune policy RLS modifiée, donc aucune
--   régression d'isolation tenant possible par cette migration.
-- - Aucun index « inutilisé » supprimé : l'advisor ne prouve pas
--   l'absence d'usage sur une fenêtre suffisante (critère #325).
-- - `audit_logs_actor_id_fkey` et `audit_logs_school_id_fkey` sont déjà
--   couverts par 20261202000000_audit_enhancements.sql
--   (audit_logs_actor_id_idx, audit_logs_school_idx) : pas de doublon.
-- - Les FK composites (school_id, X) reçoivent un index dans le même
--   ordre de colonnes ; il couvre aussi la FK simple sur school_id.
--
-- Application Production : uniquement après autorisation explicite,
-- sauvegarde vérifiée et plan de retour (#130). Sur une table volumineuse,
-- préférer CREATE INDEX CONCURRENTLY hors transaction lors de
-- l'application manuelle ; la forme ci-dessous reste rejouable en CI.

begin;

-- attendance : attendance_school_course_fk, attendance_school_student_fk,
-- attendance_updated_by_fkey
create index if not exists attendance_school_student_idx
  on public.attendance (school_id, student_id);
create index if not exists attendance_school_course_idx
  on public.attendance (school_id, course_id);
create index if not exists attendance_updated_by_idx
  on public.attendance (updated_by) where updated_by is not null;

-- courses : courses_school_class_fk, courses_school_teacher_fk
create index if not exists courses_school_class_idx
  on public.courses (school_id, classe_id);
create index if not exists courses_school_teacher_idx
  on public.courses (school_id, teacher_id) where teacher_id is not null;

-- payments : payments_school_fee_fk
create index if not exists payments_school_fee_idx
  on public.payments (school_id, fee_id);

-- teacher_activities : teacher_activities_classe_id_fkey,
-- teacher_activities_created_by_fkey, teacher_activities_school_class_fk,
-- teacher_activities_school_id_fkey (couvert par le préfixe school_id),
-- teacher_activities_school_teacher_fk, teacher_activities_validated_by_fkey
create index if not exists teacher_activities_classe_idx
  on public.teacher_activities (classe_id) where classe_id is not null;
create index if not exists teacher_activities_created_by_idx
  on public.teacher_activities (created_by) where created_by is not null;
create index if not exists teacher_activities_school_class_idx
  on public.teacher_activities (school_id, classe_id);
create index if not exists teacher_activities_school_teacher_idx
  on public.teacher_activities (school_id, teacher_id);
create index if not exists teacher_activities_validated_by_idx
  on public.teacher_activities (validated_by) where validated_by is not null;

-- teacher_payrolls : teacher_payrolls_finalized_by_fkey,
-- teacher_payrolls_school_id_fkey (couvert par le préfixe school_id),
-- teacher_payrolls_school_teacher_fk
create index if not exists teacher_payrolls_school_teacher_idx
  on public.teacher_payrolls (school_id, teacher_id);
create index if not exists teacher_payrolls_finalized_by_idx
  on public.teacher_payrolls (finalized_by) where finalized_by is not null;

commit;
