import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/admissions/applications/[id]/convert/route.ts");

test("conversion exige academic_write et l'entitlement admissions", () => {
  assert.match(route, /roleCanAccess\(access\.role,\s*"academic_write"\)/);
  assert.match(route, /requireModuleAccessFromSchoolAccess\(access,\s*"admissions"\)/);
});

test("conversion valide classe_id et curriculum_version_id", () => {
  assert.match(route, /UUID\.test\(classeId\)/);
  assert.match(route, /UUID\.test\(curriculumVersionId\)/);
  assert.match(route, /classe_et_maquette_requises/);
});

test("pre-check refuse les candidatures non acceptees", () => {
  assert.match(route, /application\.status !== "accepted" && application\.status !== "converted"/);
  assert.match(route, /candidature_non_acceptee/);
  assert.match(route, /candidature_introuvable/);
});

test("conversion appelle le RPC transactionnel et idempotent", () => {
  assert.match(route, /convert_application_to_student/);
  assert.match(route, /p_application_id/);
  assert.match(route, /p_classe_id/);
  assert.match(route, /p_curriculum_version_id/);
  assert.match(route, /p_correlation_id/);
});

test("conversion mappe les refus du RPC en statuts HTTP explicites", () => {
  assert.match(route, /pieces_non_verifiees/);
  assert.match(route, /maquette_incoherente/);
  assert.match(route, /decision_officielle_manquante/);
  assert.match(route, /candidat_deja_converti/);
  assert.match(route, /correlation_id/);
});
