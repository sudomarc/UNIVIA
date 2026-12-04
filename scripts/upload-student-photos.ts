#!/usr/bin/env node
/**
 * Upload synthetic/demo student portraits to the tenant-scoped private bucket.
 *
 * Required environment:
 * - SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL)
 * - SUPABASE_SERVICE_ROLE_KEY (server-side only)
 * - STUDENT_PHOTO_SCHOOL_ID
 * - STUDENT_PHOTO_BOY_PATH
 * - STUDENT_PHOTO_GIRL_PATH
 */
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";

const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
// Supabase UUIDs are canonical lowercase; normalize before building the Storage key.
const schoolId = process.env.STUDENT_PHOTO_SCHOOL_ID?.toLowerCase();
const schoolIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

if (!supabaseUrl || !serviceRoleKey || !schoolId || !schoolIdPattern.test(schoolId)) {
  console.error("Missing or invalid SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or STUDENT_PHOTO_SCHOOL_ID.");
  process.exit(1);
}

const photoPaths = [
  process.env.STUDENT_PHOTO_BOY_PATH,
  process.env.STUDENT_PHOTO_GIRL_PATH,
];
if (photoPaths.some((path) => !path)) {
  console.error("Set STUDENT_PHOTO_BOY_PATH and STUDENT_PHOTO_GIRL_PATH to local image files.");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey);
const photos = [
  { localPath: photoPaths[0]!, filename: "verifycheck-student-boy.png" },
  { localPath: photoPaths[1]!, filename: "verifycheck-student-girl.png" },
];

async function main() {
  const { data: buckets, error: bucketsError } = await supabase.storage.listBuckets();
  if (bucketsError) throw new Error(`Unable to list Storage buckets: ${bucketsError.message}`);

  const bucket = buckets.find((item) => item.name === "student-photos");
  if (!bucket) throw new Error('Private "student-photos" bucket is missing; apply the reviewed migration first.');
  if (bucket.public) throw new Error('Refusing to upload: "student-photos" must be a private bucket.');

  for (const photo of photos) {
    if (!fs.existsSync(photo.localPath)) {
      throw new Error(`Local image file not found: ${photo.localPath}`);
    }

    const objectPath = `${schoolId}/${photo.filename}`;
    const { data, error } = await supabase.storage
      .from("student-photos")
      .upload(objectPath, fs.readFileSync(photo.localPath), {
        contentType: "image/png",
        upsert: true,
      });

    if (error) throw new Error(`Upload failed for ${objectPath}: ${error.message}`);
    console.log(`Uploaded private object: student-photos/${data.path}`);
  }

  console.log("Private demo portraits uploaded. Update any demo student reference through the reviewed tenant workflow.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Student photo upload failed.");
  process.exitCode = 1;
});
