-- Behavioral assertions for the private student photos bucket.
-- All objects and identities are synthetic; this does not test or perform a
-- migration of real Production files.

DO $$
DECLARE
  legacy_bucket_public boolean;
  private_bucket_public boolean;
  legacy_object_count integer;
  photo_reference text;
BEGIN
  SELECT public INTO legacy_bucket_public FROM storage.buckets WHERE id = 'students';
  IF legacy_bucket_public IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'legacy_students_bucket_must_not_remain_public';
  END IF;

  SELECT public INTO private_bucket_public FROM storage.buckets WHERE id = 'student-photos';
  IF private_bucket_public IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'student_photos_bucket_must_be_private';
  END IF;

  SELECT count(*) INTO legacy_object_count FROM storage.objects WHERE bucket_id = 'students';
  IF legacy_object_count <> 0 THEN
    RAISE EXCEPTION 'legacy_bucket_must_be_empty_before_being_made_private';
  END IF;

  SELECT photo_url INTO photo_reference
  FROM public.students WHERE id = '20000000-0000-0000-0000-000000000001';
  IF photo_reference IS DISTINCT FROM '/students/verifycheck-student-boy.png' THEN
    RAISE EXCEPTION 'root_relative_student_asset_reference_must_be_preserved';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='school staff read student photos') THEN
    RAISE EXCEPTION 'private_photo_read_policy_missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='school staff upload student photos') THEN
    RAISE EXCEPTION 'private_photo_insert_policy_missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='school staff update student photos') THEN
    RAISE EXCEPTION 'private_photo_update_policy_missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='school leadership delete student photos') THEN
    RAISE EXCEPTION 'private_photo_delete_policy_missing';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname IN (
        'admin upload student photos',
        'admin update student photos',
        'admin delete student photos',
        'admin list student photos'
      )
  ) THEN
    RAISE EXCEPTION 'legacy_public_bucket_write_policy_must_be_removed';
  END IF;

  INSERT INTO storage.objects (bucket_id, name) VALUES
    ('student-photos', '10000000-0000-0000-0000-000000000001/photo-a.png'),
    ('student-photos', '10000000-0000-0000-0000-000000000002/photo-b.png');
END;
$$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
DO $$
DECLARE visible_count integer;
BEGIN
  SELECT count(*) INTO visible_count FROM storage.objects WHERE bucket_id='student-photos';
  IF visible_count <> 1 THEN RAISE EXCEPTION 'school_a_director_must_only_read_school_a_photos'; END IF;

  INSERT INTO storage.objects (bucket_id, name)
  VALUES ('student-photos', '10000000-0000-0000-0000-000000000001/director-upload.png');

  BEGIN
    INSERT INTO storage.objects (bucket_id, name)
    VALUES ('students', '10000000-0000-0000-0000-000000000001/must-be-blocked.png');
    RAISE EXCEPTION 'legacy_public_bucket_upload_was_allowed';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    INSERT INTO storage.objects (bucket_id, name)
    VALUES ('student-photos', '10000000-0000-0000-0000-000000000002/cross-tenant-upload.png');
    RAISE EXCEPTION 'cross_tenant_photo_upload_was_allowed';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$$;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', false);
DO $$
DECLARE visible_count integer;
BEGIN
  SELECT count(*) INTO visible_count FROM storage.objects WHERE bucket_id='student-photos';
  IF visible_count <> 1 THEN RAISE EXCEPTION 'school_b_director_must_only_read_school_b_photos'; END IF;
END;
$$;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000004', false);
DO $$
DECLARE visible_count integer;
BEGIN
  SELECT count(*) INTO visible_count FROM storage.objects WHERE bucket_id='student-photos';
  IF visible_count <> 0 THEN RAISE EXCEPTION 'teacher_must_not_read_student_photos'; END IF;
END;
$$;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000005', false);
DO $$
DECLARE visible_count integer;
BEGIN
  SELECT count(*) INTO visible_count FROM storage.objects WHERE bucket_id='student-photos';
  IF visible_count <> 0 THEN RAISE EXCEPTION 'accountant_must_not_read_student_photos'; END IF;
END;
$$;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
DO $$
DECLARE visible_count integer;
BEGIN
  SELECT count(*) INTO visible_count FROM storage.objects WHERE bucket_id='student-photos';
  IF visible_count <> 0 THEN RAISE EXCEPTION 'platform_dev_must_not_read_student_photos'; END IF;
END;
$$;

RESET ROLE;
SELECT 'Private student photo bucket isolation assertions passed' AS result;
