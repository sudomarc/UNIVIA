import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  formatGnf,
  resolveStudentPortalViewState,
} from "../src/lib/student-portal.ts";

/**
 * #203 — page mobile du portail Étudiant : états honnêtes, dossier
 * personnel uniquement, aucun identifiant client envoyé.
 */

const BASE = {
  loading: false,
  httpStatus: null,
  errorCode: null,
  online: true,
  hasData: false,
};

test("portal view states cover loading, session, link, deployment, offline", () => {
  assert.equal(resolveStudentPortalViewState({ ...BASE, loading: true }), "loading");
  assert.equal(resolveStudentPortalViewState({ ...BASE, hasData: true }), "ready");
  assert.equal(
    resolveStudentPortalViewState({ ...BASE, httpStatus: 401 }),
    "session-required"
  );
  assert.equal(
    resolveStudentPortalViewState({
      ...BASE,
      httpStatus: 404,
      errorCode: "portail_etudiant_non_associe",
    }),
    "not-linked"
  );
  assert.equal(
    resolveStudentPortalViewState({
      ...BASE,
      httpStatus: 503,
      errorCode: "fonctionnalite_non_deployee",
    }),
    "not-deployed"
  );
  assert.equal(
    resolveStudentPortalViewState({ ...BASE, httpStatus: 403 }),
    "permission-denied"
  );
  assert.equal(
    resolveStudentPortalViewState({ ...BASE, online: false, errorCode: "reseau" }),
    "offline"
  );
  assert.equal(resolveStudentPortalViewState({ ...BASE, httpStatus: 500 }), "error");
  // Data already loaded stays visible offline instead of blanking.
  assert.equal(
    resolveStudentPortalViewState({ ...BASE, hasData: true, online: false }),
    "ready"
  );
});

test("amounts are formatted in GNF with plain spaces", () => {
  assert.equal(formatGnf(2500000), "2 500 000 GNF");
  assert.equal(formatGnf(0), "0 GNF");
  assert.equal(formatGnf(Number.NaN), "0 GNF");
});

test("portal page exists, sends no student id, and is mobile-first", () => {
  assert.ok(existsSync("src/app/[slug]/student-portal/page.tsx"));
  const component = readFileSync("src/components/schools/StudentPortal.tsx", "utf8");
  assert.match(component, /student-portal/);
  assert.doesNotMatch(component, /student_id=/);
  assert.match(component, /Résultats publiés/);
  assert.match(component, /Hors ligne/);
  const css = readFileSync(
    "src/components/schools/StudentPortal.module.css",
    "utf8"
  );
  assert.match(css, /min-height: 48px/, "large touch targets");
  assert.match(css, /@media \(min-width: 720px\)/, "mobile-first then widen");
});
