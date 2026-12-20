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
