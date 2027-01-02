-- The guarded privacy migration must leave a populated legacy bucket untouched
-- when it aborts. All rows and object names in this database are synthetic.
DO $$
DECLARE
  legacy_bucket_public boolean;
  legacy_object_count integer;
  photo_reference text;
BEGIN
  SELECT public INTO legacy_bucket_public
  FROM storage.buckets
  WHERE id = 'students';
  IF legacy_bucket_public IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'failed_migration_must_leave_legacy_bucket_public';
  END IF;

  SELECT count(*) INTO legacy_object_count
  FROM storage.objects
  WHERE bucket_id = 'students';
  IF legacy_object_count <> 1 THEN
    RAISE EXCEPTION 'failed_migration_must_preserve_legacy_object';
  END IF;

  IF EXISTS (
    SELECT 1 FROM storage.buckets WHERE id = 'student-photos'
  ) THEN
    RAISE EXCEPTION 'failed_migration_must_rollback_private_bucket_creation';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'admin upload student photos'
  ) THEN
    RAISE EXCEPTION 'failed_migration_must_rollback_legacy_policy_removal';
  END IF;

  SELECT photo_url INTO photo_reference
  FROM public.students
  WHERE id = '20000000-0000-0000-0000-000000000001';
  IF photo_reference IS DISTINCT FROM '/students/verifycheck-student-boy.png' THEN
    RAISE EXCEPTION 'failed_migration_must_preserve_existing_photo_reference';
  END IF;
END;
$$;

SELECT 'Non-empty legacy bucket guard and transaction rollback passed' AS result;
