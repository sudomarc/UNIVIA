import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkHomeworkInput, visibleHomework } from "../src/lib/teacher-homework.ts";

/** #537 — devoirs enseignant : affectation, échéance future, périmètre. */

const assignmentId = "123e4567-e89b-42d3-a456-426614174000";
const base = {
  teaching_assignment_id: assignmentId,
  title: "Exercices chapitre 4",
  instructions: "Faire les exercices 1 à 5.",
  due_date: "2026-12-25",
};

test("devoir valide accepté, échéance passée refusée", () => {
  assert.equal(checkHomeworkInput(base, "2026-12-18").ok, true);
  assert.equal(checkHomeworkInput({ ...base, due_date: "2026-12-01" }, "2026-12-18").ok, false);
  assert.equal(checkHomeworkInput({ ...base, teaching_assignment_id: "x" }, "2026-12-18").ok, false);
});

test("un enseignant ne voit que ses devoirs, triés par échéance", () => {
  const rows = [
    { teacher_id: "t1", due_date: "2026-12-25", status: "published" },
    { teacher_id: "t2", due_date: "2026-12-20", status: "published" },
    { teacher_id: "t1", due_date: "2026-12-21", status: "published" },
  ];
  assert.deepEqual(visibleHomework(rows, "t1", false).map((r) => r.due_date), ["2026-12-21", "2026-12-25"]);
  assert.equal(visibleHomework(rows, null, true).length, 3);
  assert.equal(visibleHomework(rows, null, false).length, 0);
});

test("migration devoirs : FK tenant, RLS, non appliquée", () => {
  const sql = readFileSync(
    new URL("../supabase/migrations/20261228000003_course_homework.sql", import.meta.url),
    "utf8"
  );
  assert.match(sql, /references public\.teaching_assignments \(id, school_id\)/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /NON appliquée en Production/);
});
