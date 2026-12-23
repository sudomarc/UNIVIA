import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDemoState, DEMO_SLUG } from "../src/lib/demo-app-store.ts";
import { handleDemoApi } from "../src/lib/demo-app-api.ts";

test("espace parents : consultation uniquement, aucun formulaire ni POST", () => {
  const component = readFileSync("src/components/schools/ParentSpace.tsx", "utf8");
  assert.doesNotMatch(component, /guardian\/actions/);
  assert.doesNotMatch(component, /method: "POST"/);
  assert.doesNotMatch(component, /<form/);
  assert.match(component, /consultation uniquement/i);
  for (const route of ["overview", "attendance", "payments", "announcements"]) {
    const source = readFileSync(`src/app/api/schools/[slug]/guardian/${route}/route.ts`, "utf8");
    assert.match(source, /export async function GET/);
    assert.doesNotMatch(source, /export async function (POST|PATCH|PUT|DELETE)/);
    assert.match(source, /guardianPortalEnabled\(\)/);
  }
});

test("démo parité : le parent consulte, un autre élève est refusé, aucune écriture", () => {
  const state = createDemoState();
  for (const path of ["overview", "attendance", "payments", "announcements", "results"]) {
    const res = handleDemoApi(state, "guardian", "GET", `/api/schools/${DEMO_SLUG}/guardian/${path}`);
    assert.equal(res.status, 200, path);
  }
  const denied = handleDemoApi(state, "guardian", "GET", `/api/schools/${DEMO_SLUG}/guardian/payments?student_id=demo1-student-002`);
  assert.equal(denied.status, 403);
  const write = handleDemoApi(state, "guardian", "POST", "/api/guardian/actions", { type: "information_request", title: "x", details: "y" });
  assert.equal(write.status, 403);
});
