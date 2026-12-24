import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const route = readFileSync(
  "src/app/api/schools/[slug]/attendance/[id]/route.ts",
  "utf8"
);

test("bloc E: correction de présence disponible dans la surface tenant", () => {
  assert.match(route, /export async function PATCH/);
  assert.match(route, /resolveSchoolAccess/);
  assert.doesNotMatch(route, /import \{[^}]*requireAdmin/);
});

test("bloc E: correction réservée academic_write, motif obligatoire", () => {
  assert.match(route, /roleCanAccess\(access\.role, "academic_write"\)/);
  assert.match(route, /statut_et_justification_requis/);
  assert.match(route, /updated_by: access\.userId/);
});

test("bloc E: lecture et écriture scopées au tenant, 404 hors tenant", () => {
  assert.match(route, /\.eq\("id", id\)\.eq\("school_id", access\.school\.id\)\.maybeSingle\(\)/);
  assert.match(route, /presence_introuvable/);
  assert.match(route, /status: 404/);
});
