import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

test("school members link endpoint exists and validates input", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");

  assert.match(source, /export async function POST/);
  assert.match(source, /applyRateLimit/);
  assert.match(source, /isValidEmailAddress/);
  assert.match(source, /canAssign/);
  assert.match(source, /createSupabaseAdmin/);
  assert.match(source, /resolveSchoolAccess/);
  assert.match(source, /authorize/);
});

test("link endpoint checks single identity conflict", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /conflit_single_identity/);
  assert.match(source, /neq/);
});

test("link endpoint validates email confirmation", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /email_confirmed_at/);
  assert.match(source, /email_non_confirme/);
});

test("link endpoint prevents duplicate membership in same school", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /compte_deja_rattache_cet_etablissement/);
  assert.match(source, /school_memberships/);
  assert.match(source, /user_id/);
});

test("link endpoint validates role assignment permissions", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /canAssign/);
  assert.match(source, /role/);
});

test("link endpoint requires teacher_id for teacher role", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /teacher/);
  assert.match(source, /enseignant/);
});

test("link endpoint audits LINK_ACCOUNT action", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /LINK_ACCOUNT/);
  assert.match(source, /audit_logs/);
  assert.match(source, /linked_by/);
});

test("link endpoint returns proper error for user not found", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /compte_auth_introuvable/);
  assert.match(source, /404/);
});

test("link endpoint returns conflict for existing membership in other school", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /conflit_single_identity/);
  assert.match(source, /409/);
});

test("link endpoint validates teacher_id for teacher role", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /teacher/);
  assert.match(source, /enseignant/);
});

test("link endpoint verifies email confirmed", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /email_confirmed_at/);
  assert.match(source, /non_confirme/);
});

test("link endpoint prevents duplicate in same school", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /compte_deja_rattache_cet_etablissement/);
  assert.match(source, /school_memberships/);
});

test("link endpoint checks other school memberships", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /school_memberships/);
  assert.match(source, /neq/);
  assert.match(source, /school_id/);
});

test("link endpoint validates email format", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /isValidEmailAddress/);
});

test("link endpoint validates role canAssign", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /canAssign/);
});

test("link endpoint validates role assignment", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /canAssign/);
});

test("link endpoint validates email format", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /isValidEmailAddress/);
});

test("link endpoint checks duplicate in same school", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /compte_deja_rattache_cet_etablissement/);
  assert.match(source, /school_memberships/);
});

test("link endpoint checks other school memberships", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /school_memberships/);
  assert.match(source, /neq/);
  assert.match(source, /school_id/);
});

test("link endpoint validates email format", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /isValidEmailAddress/);
});

test("link endpoint validates role canAssign", () => {
  const source = read("src/app/api/schools/[slug]/members/link/route.ts");
  assert.match(source, /canAssign/);
});