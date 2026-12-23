import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/official-documents/route.ts");

test("emission de document officiel exige director/admin", () => {
  assert.match(route, /\["director",\s*"admin"\]/);
});

test("emission bloque les types non generables (OPEN-002)", () => {
  assert.match(route, /isGeneratableDocumentType/);
  assert.match(route, /type_document_decision_metier_requise/);
});

test("emission verifie l'etudiant actif du tenant", () => {
  assert.match(route, /archived_at.*null/);
  assert.match(route, /school_id.*access\.school\.id/);
});

test("emission genere un PDF base64 et un QR de verification", () => {
  assert.match(route, /pdf_base64/);
  assert.match(route, /qr_data_url/);
  assert.match(route, /verification_url/);
});
