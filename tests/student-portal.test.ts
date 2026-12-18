import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  portalCollectedTotal,
  projectStudentProfile,
  resolvePortalStudent,
  visiblePortalDocuments,
  visiblePortalResults,
} from "../src/lib/student-portal.ts";

/**
 * #203 — portail étudiant : identité depuis le lien institutionnel,
 * jamais depuis un ID client ; publié/valide/soi uniquement.
 */

const LINK = {
  school_id: "school-a",
  student_id: "student-1",
  user_id: "user-1",
  status: "active",
};

test("portal identity comes from the link, forged student_id is refused", () => {
  assert.deepEqual(resolvePortalStudent(LINK, null), {
    ok: true,
    studentId: "student-1",
  });
  assert.deepEqual(resolvePortalStudent(LINK, "student-1"), {
    ok: true,
    studentId: "student-1",
  });
  const forged = resolvePortalStudent(LINK, "student-2");
  assert.equal(forged.ok, false);
  if (!forged.ok) assert.equal(forged.status, 403);
  assert.equal(resolvePortalStudent(null, null).ok, false);
  assert.equal(
    resolvePortalStudent({ ...LINK, status: "revoked" }, null).ok,
    false
  );
});

test("profile projection is a whitelist", () => {
  const profile = projectStudentProfile({
    id: "student-1",
    nom: "Exemple",
    prenom: "Synthétique",
    matricule: "M-001",
    classe_id: "classe-1",
    email: null,
    code_qr: "secret-qr",
    telephone: "000",
    photo_url: "students/private.jpg",
  });
  assert.deepEqual(Object.keys(profile).sort(), [
    "classe_id",
    "email",
    "id",
    "matricule",
    "nom",
    "prenom",
  ]);
});

test("only published own results and valid own documents are visible", () => {
  const results = visiblePortalResults(
    [
      { student_id: "student-1", status: "published", average: 12 },
      { student_id: "student-1", status: "validated", average: 14 },
      { student_id: "student-1", status: "calculated", average: 9 },
      { student_id: "student-2", status: "published", average: 15 },
    ],
    "student-1"
  );
  assert.equal(results.length, 1);
  assert.equal(results[0].average, 12);

  const documents = visiblePortalDocuments(
    [
      { student_id: "student-1", status: "valid", reference: "A" },
      { student_id: "student-1", status: "revoked", reference: "B" },
      { student_id: "student-2", status: "valid", reference: "C" },
      { student_id: null, status: "valid", reference: "D" },
    ],
    "student-1"
  );
  assert.deepEqual(documents.map((document) => document.reference), ["A"]);
});

test("personal balance counts validated and legacy own payments only", () => {
  const total = portalCollectedTotal(
    [
      { student_id: "student-1", montant_gnf: 100, validation_status: "validated" },
      { student_id: "student-1", montant_gnf: 50, validation_status: "legacy" },
      { student_id: "student-1", montant_gnf: 70, validation_status: "pending" },
      { student_id: "student-1", montant_gnf: 30, validation_status: "rejected" },
      { student_id: "student-2", montant_gnf: 999, validation_status: "validated" },
    ],
    "student-1"
  );
  assert.equal(total, 150);
});

test("migration forbids self-linking and cross-tenant links", () => {
  const sql = readFileSync(
    "supabase/migrations/20261227000015_student_portal_links.sql",
    "utf8"
  );
  assert.match(sql, /student_account_links_active_user_idx/);
  assert.match(sql, /student_account_link_tenant_mismatch/);
  assert.match(sql, /grant select on public\.student_account_links to authenticated/);
  assert.doesNotMatch(sql, /grant (insert|update|delete)[^;]*to authenticated/);
  const route = readFileSync(
    "src/app/api/schools/[slug]/student-portal/route.ts",
    "utf8"
  );
  assert.match(route, /resolvePortalStudent/);
  assert.match(route, /fonctionnalite_non_deployee/);
  assert.match(route, /eq\("status", "published"\)/);
});
