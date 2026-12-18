import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canManageSessions,
  canReadSessions,
  checkSessionInput,
  checkSessionRecurrence,
  expandSessionRecurrence,
  findSessionConflict,
} from "../src/lib/teaching-assignment.ts";

const read = (path: string) => readFileSync(path, "utf8");

test("séances : rôles de gestion et de lecture", () => {
  assert.equal(canManageSessions("director"), true);
  assert.equal(canManageSessions("registrar"), true);
  assert.equal(canManageSessions("teacher"), false);
  assert.equal(canManageSessions("accountant"), false);
  assert.equal(canReadSessions("teacher"), true);
  assert.equal(canReadSessions("accountant"), false);
});

test("séances : validation du créneau, de la salle et de la capacité", () => {
  const ok = checkSessionInput({
    starts_at: "2026-12-21T08:00:00Z",
    ends_at: "2026-12-21T10:00:00Z",
    room: " Amphi A ",
    room_capacity: 60,
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.room, "Amphi A");
    assert.equal(ok.value.room_capacity, 60);
  }
  assert.equal(
    checkSessionInput({ starts_at: "2026-12-21T10:00:00Z", ends_at: "2026-12-21T08:00:00Z" }).ok,
    false
  );
  assert.equal(
    checkSessionInput({
      starts_at: "2026-12-21T08:00:00Z",
      ends_at: "2026-12-23T08:00:00Z",
    }).ok,
    false
  );
  assert.equal(
    checkSessionInput({
      starts_at: "2026-12-21T08:00:00Z",
      ends_at: "2026-12-21T10:00:00Z",
      room_capacity: 0,
    }).ok,
    false
  );
});

test("séances : adjacence acceptée, chevauchements enseignant/groupe/salle refusés", () => {
  const existing = [
    {
      id: "s1",
      teacher_id: "t1",
      group_id: "g1",
      room: "Amphi A",
      starts_at: "2026-12-21T08:00:00Z",
      ends_at: "2026-12-21T10:00:00Z",
    },
  ];
  const adjacent = {
    teacher_id: "t1",
    group_id: "g1",
    room: "Amphi A",
    starts_at: "2026-12-21T10:00:00Z",
    ends_at: "2026-12-21T12:00:00Z",
  };
  assert.equal(findSessionConflict(adjacent, existing), null);
  assert.equal(
    findSessionConflict({ ...adjacent, starts_at: "2026-12-21T09:00:00Z" }, existing)?.kind,
    "teacher"
  );
  assert.equal(
    findSessionConflict(
      { ...adjacent, teacher_id: "t2", starts_at: "2026-12-21T09:00:00Z" },
      existing
    )?.kind,
    "group"
  );
  assert.equal(
    findSessionConflict(
      { ...adjacent, teacher_id: "t2", group_id: "g2", starts_at: "2026-12-21T09:00:00Z" },
      existing
    )?.kind,
    "room"
  );
  assert.equal(
    findSessionConflict({ ...adjacent, room_capacity: 10, group_size: 30 }, existing)?.kind,
    "capacity"
  );
});

test("séances : route tenant-scopée, enseignant limité, repli 503", () => {
  const route = read("src/app/api/schools/[slug]/teaching-sessions/route.ts");
  assert.match(route, /authorizeAcademicRequestAny/);
  assert.match(route, /canManageSessions\(access\.role\)/);
  assert.match(route, /access\.role === "teacher"/);
  assert.match(route, /findSessionConflict/);
  assert.match(route, /assignmentCoversDate/);
  assert.match(route, /fonctionnalite_non_deployee/);
  // Enseignant et groupe dérivés de l'affectation, jamais du client.
  assert.match(route, /teacher_id: assignment\.teacher_id/);
  assert.doesNotMatch(route, /body\.teacher_id/);
});

test("séances : migration RLS et FK composites tenant", () => {
  const migration = read(
    "supabase/migrations/20261227000037_teaching_sessions.sql"
  );
  assert.match(migration, /enable row level security/);
  assert.match(migration, /teaching_sessions_assignment_school_fk/);
  assert.match(migration, /teaching_sessions_group_school_fk/);
  assert.match(migration, /check \(ends_at > starts_at\)/);
  assert.match(migration, /cancel_reason is not null/);
});

test("récurrence : règle hebdomadaire bornée, rien hors règle explicite", () => {
  assert.equal(
    checkSessionRecurrence({ frequency: "weekly", interval_weeks: 1, occurrences: 12 }).ok,
    true
  );
  assert.equal(
    checkSessionRecurrence({ frequency: "daily", interval_weeks: 1, occurrences: 12 }).ok,
    false
  );
  assert.equal(
    checkSessionRecurrence({ frequency: "weekly", interval_weeks: 0, occurrences: 12 }).ok,
    false
  );
  assert.equal(
    checkSessionRecurrence({ frequency: "weekly", interval_weeks: 5, occurrences: 12 }).ok,
    false
  );
  assert.equal(
    checkSessionRecurrence({ frequency: "weekly", interval_weeks: 1, occurrences: 1 }).ok,
    false
  );
  assert.equal(
    checkSessionRecurrence({ frequency: "weekly", interval_weeks: 1, occurrences: 53 }).ok,
    false
  );
  assert.equal(
    checkSessionRecurrence({ frequency: "weekly", interval_weeks: 1, occurrences: 2.5 }).ok,
    false
  );
});

test("récurrence : expansion hebdomadaire déterministe, durée préservée", () => {
  const occurrences = expandSessionRecurrence(
    { starts_at: "2026-12-21T08:00:00Z", ends_at: "2026-12-21T10:00:00Z" },
    { frequency: "weekly", interval_weeks: 2, occurrences: 3 }
  );
  assert.deepEqual(
    occurrences.map((o) => [o.index, o.starts_at, o.ends_at]),
    [
      [0, "2026-12-21T08:00:00.000Z", "2026-12-21T10:00:00.000Z"],
      [1, "2027-01-04T08:00:00.000Z", "2027-01-04T10:00:00.000Z"],
      [2, "2027-01-18T08:00:00.000Z", "2027-01-18T10:00:00.000Z"],
    ]
  );
  assert.deepEqual(
    expandSessionRecurrence(
      { starts_at: "invalide", ends_at: "2026-12-21T10:00:00Z" },
      { frequency: "weekly", interval_weeks: 1, occurrences: 3 }
    ),
    []
  );
});

test("récurrence : route tout-ou-rien, idempotente, conflits par occurrence", () => {
  const route = read("src/app/api/schools/[slug]/teaching-sessions/route.ts");
  assert.match(route, /checkSessionRecurrence/);
  assert.match(route, /expandSessionRecurrence/);
  assert.match(route, /idempotent_replay/);
  assert.match(route, /recurrence_key_conflit/);
  assert.match(route, /occurrence_starts_at/);
  // Chaque occurrence revérifie la période d'affectation et les conflits.
  assert.match(route, /assignmentCoversDate\(assignment, occurrence\.starts_at/);
  // Annulation d'occurrence : le PATCH motivé existant cible une seule ligne.
  assert.match(route, /action !== "cancel"/);
  assert.match(route, /\.eq\("id", id\)/);
});

test("récurrence : migration idempotence scopée tenant et cohérence", () => {
  const migration = read(
    "supabase/migrations/20261227000039_teaching_session_recurrence.sql"
  );
  assert.match(migration, /teaching_sessions_recurrence_uidx/);
  assert.match(migration, /\(school_id, recurrence_key, recurrence_index\)/);
  assert.match(migration, /teaching_sessions_recurrence_coherence/);
  assert.match(migration, /recurrence_index between 0 and 51/);
});
