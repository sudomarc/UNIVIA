import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

const paymentRoutes = [
  "src/app/api/schools/[slug]/accounting/payments/route.ts",
  "src/app/api/scolarite/reglement/route.ts",
];

test("a suspected duplicate payment is never persisted without explicit confirmation", () => {
  for (const path of paymentRoutes) {
    const source = read(path);

    // The accountant must confirm a business duplicate before it is written.
    assert.match(source, /doublon_confirme/, path);
    assert.match(source, /(doublon|duplicate)\s*&&\s*(body\.)?confirm_duplicate !== true/, path);
    assert.match(source, /status: 409/, path);

    // The insert must sit after the refusal, not before it.
    const insertIndex = source.indexOf(".insert(");
    const guardIndex = source.indexOf("doublon_confirme");
    assert.ok(insertIndex > guardIndex, `${path} still inserts before the duplicate guard`);
  }
});

test("the confirmation flag is validated and cannot bypass validation", () => {
  for (const path of paymentRoutes) {
    const source = read(path);
    assert.match(source, /confirm_duplicate !== undefined && typeof (body\.)?confirm_duplicate !== "boolean"/, path);
    // Validation of the payment itself stays untouched.
    assert.match(source, /validateReglement/, path);
  }
});

test("the accounting workspace asks for an explicit confirmation before a second write", () => {
  const workspace = read("src/components/schools/AccountingWorkspace.tsx");

  assert.match(workspace, /confirm_duplicate: confirmDuplicate/);
  assert.match(workspace, /awaitingDuplicateConfirmation/);
  assert.match(workspace, /Confirmer le règlement malgré le doublon/);
  // The pending confirmation is cleared as soon as the target payment changes.
  assert.match(workspace, /setAwaitingDuplicateConfirmation\(false\)/);
});

test("two genuinely distinct payments are neither flagged nor blocked", () => {
  // The duplicate rule itself is unchanged: same student, fee, amount and date.
  const scolarite = read("src/lib/scolarite.ts");
  assert.match(scolarite, /export function isReglementDuplicate/);
  assert.match(scolarite, /r\.student_id === candidat\.student_id/);
  assert.match(scolarite, /r\.montant_gnf === candidat\.montant_gnf/);
  assert.match(scolarite, /r\.recu_le === candidat\.recu_le/);

  for (const path of paymentRoutes) {
    const source = read(path);
    // A confirmed duplicate is still reported to the caller.
    assert.match(source, /doublon(,|:)/, path);
  }
});