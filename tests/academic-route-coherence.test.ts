import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

test("student results keep one revision per administrative enrollment and period", () => {
  const source = read("src/app/api/schools/[slug]/student-results/route.ts");

  // Scoping the previous revision to the same period stops a second-period
  // calculation from superseding the first one, and from being refused because
  // the first one is validated or published.
  assert.match(source, /is\("academic_period_id", null\)/);
  assert.match(source, /eq\("academic_period_id", periodId\)/);
  assert.match(source, /is\("semester_id", null\)/);
  assert.match(source, /eq\("semester_id", semesterId\)/);
  assert.match(source, /existingQuery/);
});

test("per-unit validation reuses the shared weighting helper", () => {
  const source = read("src/app/api/schools/[slug]/student-results/route.ts");

  assert.match(source, /averageOfGrades/);
  // The duplicated inline weighting (which ignored an explicit zero weight) is gone.
  assert.doesNotMatch(source, /grade\.weight \? grade\.coefficient/);
});

test("grade entry is open to teachers through their own workspace capability", () => {
  const route = read("src/app/api/schools/[slug]/student-grades/route.ts");
  const helper = read("src/lib/academic-route-auth.ts");

  // `academic_read` alone excludes teachers, so a single-capability guard made
  // the documented teacher workflow unreachable.
  assert.match(route, /authorizeAcademicRequestAny\(request, slug, \["academic_read", "teacher_workspace"\]\)/);
  // Only the read route may still require the single academic capability.
  assert.equal((route.match(/authorizeAcademicRequest\(request, slug, "academic_read"\)/g) ?? []).length, 1);
  assert.match(helper, /export async function authorizeAcademicRequestAny/);
  assert.match(helper, /capabilities\.some\(/);
});

test("teacher grade entry stays inside the authenticated tenant", () => {
  const route = read("src/app/api/schools/[slug]/student-grades/route.ts");

  assert.match(route, /eq\("school_id", access\.school\.id\)/);
  assert.doesNotMatch(route, /school_id:\s*body\./);
});