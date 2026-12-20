import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const validationRoute = read("src/app/api/schools/[slug]/accounting/payments/[id]/validation/route.ts");
const receiptRoute = read("src/app/api/schools/[slug]/accounting/payments/[id]/receipt/route.ts");

test("validation de paiement exige finance_write", () => {
  assert.match(validationRoute, /roleCanAccess\(access\.role,\s*"finance_write"\)/);
});

test("validation de paiement est atomique (pending/legacy uniquement)", () => {
  assert.match(validationRoute, /\.in\("validation_status",\s*\["pending",\s*"legacy"\]\)/);
  assert.match(validationRoute, /paiement_deja_decide/);
});

test("validation de paiement declenche le credit etudiant sur validation", () => {
  assert.match(validationRoute, /create_student_credit_from_payment/);
});

test("reçu PDF exige un paiement validé", () => {
  assert.match(receiptRoute, /isReceiptEligible/);
  assert.match(receiptRoute, /recu_apres_validation_uniquement/);
});

test("reçu PDF versionne et historise (supersedes_id)", () => {
  assert.match(receiptRoute, /supersedes_id/);
  assert.match(receiptRoute, /version/);
  assert.match(receiptRoute, /content_hash/);
});
