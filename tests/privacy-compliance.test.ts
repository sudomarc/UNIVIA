import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PRIVACY_INVENTORY,
  findPrivacyInventoryCategory,
  isPrivacyInventoryComplete,
  privacyClaimIsAllowed,
} from "../src/lib/privacy-compliance.ts";

test("l'inventaire couvre les catégories sensibles principales", () => {
  assert.equal(findPrivacyInventoryCategory("student_identity")?.category, "student_identity");
  assert.equal(findPrivacyInventoryCategory("minor_guardian")?.category, "minor_guardian");
  assert.equal(findPrivacyInventoryCategory("candidate_documents")?.category, "candidate_documents");
  assert.ok(isPrivacyInventoryComplete());
});

test("aucune durée n'est déclarée comme légalement décidée", () => {
  assert.ok(PRIVACY_INVENTORY.every((row) => row.retentionStatus === "non_decidee"));
  assert.ok(PRIVACY_INVENTORY.every((row) => row.legalStatus !== "valide_par_responsable"));
});

test("aucune revendication juridique n'est autorisée sans validation responsable", () => {
  assert.equal(privacyClaimIsAllowed("non_valide"), false);
  assert.equal(privacyClaimIsAllowed("preliminaire"), false);
  assert.equal(privacyClaimIsAllowed("valide_par_responsable"), true);
});
