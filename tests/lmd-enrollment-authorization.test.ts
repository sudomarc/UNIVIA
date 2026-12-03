import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const adminRoute = readFileSync("src/app/api/schools/[slug]/administrative-enrollments/route.ts", "utf8");
const pedagogicalRoute = readFileSync("src/app/api/schools/[slug]/pedagogical-enrollments/route.ts", "utf8");
const permissions = readFileSync("src/lib/school-permissions.ts", "utf8");

test("administrative enrollment uses academic read and write capabilities, not finance", () => {
  assert.match(adminRoute, /roleCanAccess\(access\.role,\s*"academic_read"\)/);
  assert.match(adminRoute, /roleCanAccess\(access\.role,\s*"academic_write"\)/);
  assert.doesNotMatch(adminRoute, /roleCanAccess\(access\.role,\s*"finance_(read|write)"\)/);
  assert.match(adminRoute, /\.eq\("academic_year_id", academic_year_id\)/);
});

test("pedagogical enrollment reads require a tenant-owned parent enrollment", () => {
  assert.match(pedagogicalRoute, /roleCanAccess\(access\.role,\s*"academic_read"\)/);
  assert.match(pedagogicalRoute, /\.eq\("school_id", access\.school\.id\)/);
  assert.match(pedagogicalRoute, /if \(!adminEnrollmentId \|\| !UUID\.test\(adminEnrollmentId\)\)/);
  assert.match(pedagogicalRoute, /\.eq\("administrative_enrollment_id", parentEnrollment\.id\)/);
});

test("pedagogical enrollment writes require academic_write, not finance_write", () => {
  assert.match(pedagogicalRoute, /roleCanAccess\(access\.role,\s*"academic_write"\)/);
  assert.doesNotMatch(pedagogicalRoute, /roleCanAccess\(access\.role,\s*"finance_write"\)/);
});

test("UE, curriculum version, semester and administrative enrollment must share the same academic context", () => {
  assert.match(pedagogicalRoute, /\.eq\("id", adminEnrollment\.curriculum_version_id\)/);
  assert.match(pedagogicalRoute, /\.eq\("program_id", adminEnrollment\.program_id\)/);
  assert.match(pedagogicalRoute, /\.eq\("academic_year_id", adminEnrollment\.academic_year_id\)/);
  assert.match(pedagogicalRoute, /ue\.curriculum_version_id !== adminEnrollment\.curriculum_version_id/);
  assert.match(pedagogicalRoute, /ue\.semester_id !== semester_id/);
  assert.match(pedagogicalRoute, /sem\.academic_year_id !== adminEnrollment\.academic_year_id/);
});

test("academic_read is separate from finance capabilities and excludes accountants and teachers", () => {
  assert.match(permissions, /director: \[[^\]]*"academic_read"/);
  assert.match(permissions, /admin: \[[^\]]*"academic_read"/);
  assert.match(permissions, /registrar: \[[^\]]*"academic_read"/);
  assert.doesNotMatch(permissions, /accountant: \[[^\]]*"academic_read"/);
  assert.doesNotMatch(permissions, /teacher: \[[^\]]*"academic_read"/);
});


test("UE creation resolves the owning program and academic year by IDs", () => {
  const ueRoute = readFileSync("src/app/api/schools/[slug]/ues/route.ts", "utf8");

  assert.match(ueRoute, /select\("id,program_id,academic_year_id"\)/);
  assert.match(ueRoute, /\.eq\("id", curriculumVersion\.program_id\)/);
  assert.match(ueRoute, /\.eq\("school_id", access\.school\.id\)/);
  // New generic structure uses academic_periods instead of semesters for non-LMD
  assert.match(ueRoute, /select\("id,academic_year_id"/);
  assert.match(ueRoute, /period\.academic_year_id !== curriculumVersion\.academic_year_id/);
  assert.doesNotMatch(ueRoute, /\.eq\("program_id",\s*\(await/);
  assert.doesNotMatch(ueRoute, /\.eq\("academic_year_id",\s*\(await/);
});

const structuralLmdRoutes = [
  "academic-years",
  "faculties",
  "departments",
  "programs",
  "lmd-levels",
  "semesters",
  "ues",
  "ecs",
  "curriculum-versions",
  "academic-rules",
].map((name) => readFileSync("src/app/api/schools/[slug]/" + name + "/route.ts", "utf8"));

test("LMD structure endpoints use academic permissions and never finance permissions", () => {
  for (const route of structuralLmdRoutes) {
    assert.match(route, /roleCanAccess\(access\.role,\s*"academic_read"\)/);
    assert.match(route, /roleCanAccess\(access\.role,\s*"academic_write"\)/);
    assert.doesNotMatch(route, /roleCanAccess\(access\.role,\s*"finance_(read|write)"\)/);
  }
});
