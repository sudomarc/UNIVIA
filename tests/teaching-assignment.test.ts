import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assignmentCoversDate,
  checkAssignmentClose,
  findSessionConflict,
  isValidAssignmentPeriod,
} from "../src/lib/teaching-assignment.ts";

/**
 * #182 — affectations datées avec groupe, clôture motivée historisée,
 * conflits de séance enseignant/salle/groupe/capacité.
 */

test("assignment period must be ordered civil dates", () => {
  assert.equal(isValidAssignmentPeriod("2026-09-01", "2027-06-30"), true);
  assert.equal(isValidAssignmentPeriod(null, null), true);
  assert.equal(isValidAssignmentPeriod("2027-06-30", "2026-09-01"), false);
  assert.equal(isValidAssignmentPeriod("01/09/2026", null), false);
});

test("assignment covers only dates inside its validity period", () => {
  const assignment = { starts_on: "2026-09-01", ends_on: "2027-01-31", is_active: true };
  assert.equal(assignmentCoversDate(assignment, "2026-09-01"), true);
  assert.equal(assignmentCoversDate(assignment, "2027-01-31"), true);
  assert.equal(assignmentCoversDate(assignment, "2026-08-31"), false);
  assert.equal(assignmentCoversDate(assignment, "2027-02-01"), false);
  assert.equal(
    assignmentCoversDate({ ...assignment, closed_at: "2026-12-01T00:00:00Z" }, "2026-12-15"),
    false
  );
  assert.equal(assignmentCoversDate({ ...assignment, is_active: false }, "2026-12-15"), false);
});

test("closing an assignment requires an academic role and a reason", () => {
  const assignment = { starts_on: null, ends_on: null, is_active: true };
  assert.equal(
    checkAssignmentClose({ role: "registrar", assignment, reason: "Remplacement enseignant" }).allowed,
    true
  );
  assert.deepEqual(checkAssignmentClose({ role: "teacher", assignment, reason: "Motif" }), {
    allowed: false,
    error: "role_non_autorise",
  });
  assert.deepEqual(checkAssignmentClose({ role: "director", assignment }), {
    allowed: false,
    error: "motif_requis",
  });
  assert.deepEqual(
    checkAssignmentClose({
      role: "director",
      assignment: { ...assignment, is_active: false },
      reason: "Motif",
    }),
    { allowed: false, error: "affectation_deja_cloturee" }
  );
});

const EXISTING = [
  {
    id: "s1",
    teacher_id: "t1",
    group_id: "g1",
    room: "Amphi A",
    starts_at: "2026-12-18T08:00:00Z",
    ends_at: "2026-12-18T10:00:00Z",
  },
];

test("session conflicts cover teacher, group, room and capacity", () => {
  const base = {
    teacher_id: "t2",
    group_id: "g2",
    room: "Salle 12",
    starts_at: "2026-12-18T09:00:00Z",
    ends_at: "2026-12-18T11:00:00Z",
  };
  assert.equal(findSessionConflict(base, EXISTING), null);
  assert.equal(findSessionConflict({ ...base, teacher_id: "t1" }, EXISTING)?.kind, "teacher");
  assert.equal(findSessionConflict({ ...base, group_id: "g1" }, EXISTING)?.kind, "group");
  assert.equal(findSessionConflict({ ...base, room: " amphi a " }, EXISTING)?.kind, "room");
  assert.equal(
    findSessionConflict({ ...base, room_capacity: 30, group_size: 45 }, EXISTING)?.kind,
    "capacity"
  );
});

test("adjacent sessions and invalid slots are handled exactly", () => {
  assert.equal(
    findSessionConflict(
      {
        teacher_id: "t1",
        group_id: "g1",
        room: "Amphi A",
        starts_at: "2026-12-18T10:00:00Z",
        ends_at: "2026-12-18T12:00:00Z",
      },
      EXISTING
    ),
    null
  );
  assert.equal(
    findSessionConflict(
      {
        teacher_id: "t1",
        group_id: "g1",
        room: null,
        starts_at: "2026-12-18T12:00:00Z",
        ends_at: "2026-12-18T10:00:00Z",
      },
      EXISTING
    )?.kind,
    "invalid"
  );
  // Modifier sa propre séance ne crée pas de conflit avec elle-même.
  assert.equal(findSessionConflict({ ...EXISTING[0] }, EXISTING), null);
});

test("migration adds group, period, motivated closure and append-only history", () => {
  const sql = readFileSync(
    new URL(
      "../supabase/migrations/20261227000011_teaching_assignment_periods.sql",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(sql, /add column if not exists student_group_id uuid/);
  assert.match(sql, /foreign key \(student_group_id, school_id\)/);
  assert.match(sql, /ends_on >= starts_on/);
  assert.match(sql, /create table if not exists public\.teaching_assignment_events/);
  assert.match(sql, /grant select, insert on public\.teaching_assignment_events to authenticated/);
  assert.doesNotMatch(sql, /grant [^;]*(update|delete)[^;]*teaching_assignment_events to authenticated/);
});
