import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canPublishAnnouncement,
  checkAnnouncementInput,
  summarizeDirectorQueue,
} from "../src/lib/director-decisions.ts";

/** #534 — Direction qui décide : file résumée, annonces réservées. */

test("seules Direction et Administration publient une annonce", () => {
  assert.equal(canPublishAnnouncement("director"), true);
  assert.equal(canPublishAnnouncement("admin"), true);
  assert.equal(canPublishAnnouncement("registrar"), false);
  assert.equal(canPublishAnnouncement("teacher"), false);
});

test("annonce validée : titre, texte et audience bornés", () => {
  assert.equal(checkAnnouncementInput({ title: "Rentrée", body: "Lundi 8h", audience: "school" }).ok, true);
  assert.equal(checkAnnouncementInput({ title: "Rentrée", body: "Lundi 8h", audience: "public" }).ok, false);
  assert.equal(checkAnnouncementInput({ title: "x", body: "Lundi 8h", audience: "school" }).ok, false);
});

test("file Direction : compte, montant et ancienneté, autres rôles exclus", () => {
  const summary = summarizeDirectorQueue([
    { handler_role: "director", status: "pending", type: "fee_discount", amount_gnf: 750000, created_at: "2026-12-17T08:00:00Z" },
    { handler_role: "director", status: "in_review", type: "leave_request", amount_gnf: null, created_at: "2026-12-16T08:00:00Z" },
    { handler_role: "director", status: "approved", type: "fee_discount", amount_gnf: 1000, created_at: "2026-12-15T08:00:00Z" },
    { handler_role: "registrar", status: "pending", type: "attestation", amount_gnf: null, created_at: "2026-12-14T08:00:00Z" },
  ]);
  assert.equal(summary.pending, 1);
  assert.equal(summary.inReview, 1);
  assert.equal(summary.totalAmountGnf, 750000);
  assert.equal(summary.oldestCreatedAt, "2026-12-16T08:00:00Z");
  assert.deepEqual(summary.byType, { fee_discount: 1, leave_request: 1 });
});

test("migration annonces : RLS tenant, publication Direction, non appliquée", () => {
  const sql = readFileSync(
    new URL("../supabase/migrations/20261228000001_school_announcements.sql", import.meta.url),
    "utf8"
  );
  assert.match(sql, /enable row level security/);
  assert.match(sql, /in \('director', 'admin'\)/);
  assert.match(sql, /NON appliquée en Production/);
});
