import { test } from "node:test";
import assert from "node:assert/strict";
import { studentPhotoSrc, isPrivateStudentPhoto, isLegacyPublicStudentPhoto, buildStudentPhotoPath } from "../src/lib/student-photo-url.ts";

test("studentPhotoSrc uses root-relative public assets unchanged", () => {
  assert.equal(
    studentPhotoSrc("/students/verifycheck-student-boy.png", "https://example.supabase.co"),
    "/students/verifycheck-student-boy.png"
  );
});

test("studentPhotoSrc preserves absolute URLs", () => {
  assert.equal(
    studentPhotoSrc("https://cdn.example.com/student.png", "https://example.supabase.co"),
    "https://cdn.example.com/student.png"
  );
});

test("studentPhotoSrc fails closed for legacy public students bucket references", () => {
  // #162: no public Storage URL is ever constructed for legacy references.
  assert.equal(studentPhotoSrc("students/student.png", "https://example.supabase.co/"), null);
  assert.equal(studentPhotoSrc("photo.png", "https://example.supabase.co/"), null);
});

test("studentPhotoSrc returns null when no usable reference is available", () => {
  assert.equal(studentPhotoSrc(null, "https://example.supabase.co"), null);
  assert.equal(studentPhotoSrc("students/student.png", null), null);
});

test("isPrivateStudentPhoto identifies student-photos/ paths", () => {
  assert.equal(isPrivateStudentPhoto("student-photos/school-id/photo.png"), true);
  assert.equal(isPrivateStudentPhoto("student-photos/"), true); // startsWith matches
  assert.equal(isPrivateStudentPhoto("students/photo.png"), false);
  assert.equal(isPrivateStudentPhoto("/students/photo.png"), false);
  assert.equal(isPrivateStudentPhoto(null), false);
});

test("isLegacyPublicStudentPhoto identifies students/ paths", () => {
  assert.equal(isLegacyPublicStudentPhoto("students/photo.png"), true);
  assert.equal(isLegacyPublicStudentPhoto("student-photos/school-id/photo.png"), false);
  assert.equal(isLegacyPublicStudentPhoto("/students/photo.png"), false);
  assert.equal(isLegacyPublicStudentPhoto(null), false);
});

test("buildStudentPhotoPath constructs correct private path", () => {
  const schoolId = "10000000-0000-0000-0000-000000000001";
  const filename = "photo.png";
  assert.equal(
    buildStudentPhotoPath(schoolId, filename),
    "student-photos/10000000-0000-0000-0000-000000000001/photo.png"
  );
});

test("buildStudentPhotoPath normalizes schoolId case", () => {
  // UUIDs should be lowercase in Storage paths
  const schoolId = "AAAAAAAA-0000-0000-0000-000000000001";
  const filename = "photo.png";
  assert.equal(
    buildStudentPhotoPath(schoolId, filename),
    "student-photos/aaaaaaaa-0000-0000-0000-000000000001/photo.png"
  );
});
