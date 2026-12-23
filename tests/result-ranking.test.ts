import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatBulletinLines, rankResults } from "../src/lib/result-ranking.ts";

test("rankResults ranks by average desc and marks ties", () => {
  const ranked = rankResults([
    { student_id: "s1", average: 12, status: "published" },
    { student_id: "s2", average: 15, status: "published" },
    { student_id: "s3", average: 12, status: "published" },
    { student_id: "s4", average: null, status: "calculated" },
  ]);
  assert.deepEqual(ranked.map((row) => ({ id: row.student_id, rank: row.rank, tie: row.tie })), [
    { id: "s2", rank: 1, tie: false },
    { id: "s1", rank: 2, tie: true },
    { id: "s3", rank: 2, tie: true },
    { id: "s4", rank: null, tie: false },
  ]);
});

test("formatBulletinLines includes average and ranking", () => {
  const lines = formatBulletinLines({
    schoolName: "Ecole Test",
    studentName: "Awa Test",
    periodLabel: "Semestre 1",
    average: 13.5,
    creditsEarned: 30,
    decision: "admitted",
    rank: 2,
    totalRanked: 20,
    status: "published",
  });
  assert.match(lines.join("\n"), /Moyenne : 13\.50/);
  assert.match(lines.join("\n"), /Classement : 2 \/ 20/);
});

test("guardian results route is fail-closed and only published results are exposed", () => {
  const route = readFileSync("src/app/api/schools/[slug]/guardian/results/route.ts", "utf8");
  assert.match(route, /guardianPortalEnabled\(\)/);
  assert.match(route, /canGuardianSee/);
  assert.match(route, /results_published/);
  assert.match(route, /eq\("status", "published"\)/);
  assert.match(route, /eq\("school_id", school\.id\)/);
});

test("guardian results expose student name, never only the UUID", () => {
  const route = readFileSync("src/app/api/schools/[slug]/guardian/results/route.ts", "utf8");
  assert.match(route, /student_name/);
  assert.match(route, /student_matricule/);
  const component = readFileSync("src/components/schools/GuardianResults.tsx", "utf8");
  assert.match(component, /student_name/);
  assert.doesNotMatch(component, /<td>\{row\.student_id\}<\/td>/);
  const ranking = readFileSync("src/app/api/schools/[slug]/student-results/ranking/route.ts", "utf8");
  assert.match(ranking, /student_name/);
});

test("demo parity: guardian sees published results read-only, staff sees ranking", async () => {
  const { createDemoState, DEMO_SLUG } = await import("../src/lib/demo-app-store.ts");
  const { handleDemoApi } = await import("../src/lib/demo-app-api.ts");
  const state = createDemoState();
  const res = handleDemoApi(state, "guardian", "GET", `/api/schools/${DEMO_SLUG}/guardian/results`);
  assert.equal(res.status, 200);
  const body = res.json as { results: Array<{ student_name: string; status: string }> };
  assert.ok(body.results.length >= 1);
  assert.ok(body.results.every((row) => row.status === "published" && row.student_name.length > 0));
  const denied = handleDemoApi(state, "guardian", "GET", `/api/schools/${DEMO_SLUG}/guardian/results?student_id=demo1-student-002`);
  assert.equal(denied.status, 403);
  const ranking = handleDemoApi(state, "registrar", "GET", `/api/schools/${DEMO_SLUG}/student-results/ranking`);
  assert.equal(ranking.status, 200);
  const demo = readFileSync("src/components/demo/DemoApp.tsx", "utf8");
  assert.match(demo, /GuardianResults/);
});
