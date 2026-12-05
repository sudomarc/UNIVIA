import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveStudentPhotoUrlServer } from "../src/lib/student-photo-url.ts";

/**
 * Mock Supabase admin client for testing.
 * We only need to mock the storage.from().createSignedUrl() method.
 */
function createMockSupabaseAdmin(signedUrl: string | null, error: Error | null = null) {
  return {
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: async (path: string, expiresIn: number) => ({
          data: signedUrl ? { signedUrl } : null,
          error,
        }),
      }),
    },
  } as ReturnType<typeof import("@/lib/supabase-admin").createSupabaseAdmin>;
}

test("resolveStudentPhotoUrlServer returns root-relative assets unchanged", async () => {
  const mockAdmin = createMockSupabaseAdmin(null);
  const result = await resolveStudentPhotoUrlServer(
    "/students/verifycheck-student-boy.png",
    mockAdmin,
    "school-id",
    "https://example.supabase.co"
  );
  assert.equal(result, "/students/verifycheck-student-boy.png");
});

test("resolveStudentPhotoUrlServer preserves absolute URLs", async () => {
  const mockAdmin = createMockSupabaseAdmin(null);
  const result = await resolveStudentPhotoUrlServer(
    "https://cdn.example.com/student.png",
    mockAdmin,
    "school-id",
    "https://example.supabase.co"
  );
  assert.equal(result, "https://cdn.example.com/student.png");
});

test("resolveStudentPhotoUrlServer generates signed URL for private bucket path", async () => {
  const expectedSignedUrl = "https://example.supabase.co/storage/v1/object/sign/student-photos/school-id/photo.png?token=abc";
  const mockAdmin = createMockSupabaseAdmin(expectedSignedUrl);

  const result = await resolveStudentPhotoUrlServer(
    "student-photos/school-id/photo.png",
    mockAdmin,
    "school-id",
    "https://example.supabase.co"
  );
  assert.equal(result, expectedSignedUrl);
});

test("resolveStudentPhotoUrlServer rejects cross-tenant private bucket access", async () => {
  const mockAdmin = createMockSupabaseAdmin("https://signed.url");

  const result = await resolveStudentPhotoUrlServer(
    "student-photos/other-school-id/photo.png",
    mockAdmin,
    "school-id",
    "https://example.supabase.co"
  );
  assert.equal(result, null);
});

test("resolveStudentPhotoUrlServer rejects invalid private path format", async () => {
  const mockAdmin = createMockSupabaseAdmin("https://signed.url");

  // Missing school ID part
  const result1 = await resolveStudentPhotoUrlServer(
    "student-photos/photo.png",
    mockAdmin,
    "school-id",
    "https://example.supabase.co"
  );
  assert.equal(result1, null);

  // Too many path parts
  const result2 = await resolveStudentPhotoUrlServer(
    "student-photos/school-id/folder/photo.png",
    mockAdmin,
    "school-id",
    "https://example.supabase.co"
  );
  assert.equal(result2, null);
});

test("resolveStudentPhotoUrlServer generates public URL for legacy students bucket", async () => {
  const mockAdmin = createMockSupabaseAdmin(null);

  const result = await resolveStudentPhotoUrlServer(
    "students/photo.png",
    mockAdmin,
    "school-id",
    "https://example.supabase.co"
  );
  assert.equal(result, "https://example.supabase.co/storage/v1/object/public/students/photo.png");
});

test("resolveStudentPhotoUrlServer returns null for null input", async () => {
  const mockAdmin = createMockSupabaseAdmin(null);

  const result = await resolveStudentPhotoUrlServer(
    null,
    mockAdmin,
    "school-id",
    "https://example.supabase.co"
  );
  assert.equal(result, null);
});

test("resolveStudentPhotoUrlServer handles createSignedUrl error", async () => {
  const mockAdmin = createMockSupabaseAdmin(null, new Error("Storage error"));

  const result = await resolveStudentPhotoUrlServer(
    "student-photos/school-id/photo.png",
    mockAdmin,
    "school-id",
    "https://example.supabase.co"
  );
  assert.equal(result, null);
});