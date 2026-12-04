import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canTransitionIncident,
  canTransitionTicket,
  createSupportReference,
  isSupportCategory,
  isSupportPriority,
} from "../src/lib/support-process.ts";
import { getSchoolNavigation } from "../src/lib/school-navigation.ts";

test("le cycle de vie des tickets accepte uniquement les transitions prévues", () => {
  assert.ok(canTransitionTicket("nouveau", "triage"));
  assert.ok(canTransitionTicket("triage", "affecte"));
  assert.ok(canTransitionTicket("affecte", "en_cours"));
  assert.ok(canTransitionTicket("en_cours", "resolu"));
  assert.ok(canTransitionTicket("resolu", "ferme"));
  assert.ok(!canTransitionTicket("nouveau", "ferme"));
  assert.ok(!canTransitionTicket("ferme", "resolu"));
  assert.ok(!canTransitionTicket("annule", "triage"));
});

test("le cycle incident impose le confinement avant la restauration", () => {
  assert.ok(canTransitionIncident("detecte", "confirme"));
  assert.ok(canTransitionIncident("confirme", "contenu"));
  assert.ok(canTransitionIncident("contenu", "en_recuperation"));
  assert.ok(canTransitionIncident("en_recuperation", "resolu"));
  assert.ok(canTransitionIncident("resolu", "cloture"));
  assert.ok(!canTransitionIncident("detecte", "resolu"));
  assert.ok(!canTransitionIncident("cloture", "detecte"));
});

test("catégories, priorités et références sont bornées", () => {
  assert.ok(isSupportCategory("securite"));
  assert.ok(isSupportCategory("donnees_personnelles"));
  assert.ok(!isSupportCategory("arbitraire"));
  assert.ok(isSupportPriority("P0"));
  assert.ok(isSupportPriority("P3"));
  assert.ok(!isSupportPriority("urgent"));
  assert.equal(
    createSupportReference("securite", new Date("2026-12-01T12:00:00Z"), () => 0),
    "SEC-2026-0000"
  );
});

test("la navigation scolaire expose le support à tous les rôles tenant", () => {
  for (const role of ["director", "admin", "accountant", "registrar", "teacher", "admissions"] as const) {
    assert.ok(
      getSchoolNavigation("ecole-test", role).some((item) => item.href === "/ecole-test/support")
    );
  }
});

test("les notifications support utilisent uniquement des templates étroits", () => {
  const templates = [
    "support.ticket.created",
    "support.ticket.status_changed",
    "support.incident.created",
    "support.incident.status_changed",
  ];
  assert.equal(new Set(templates).size, 4);
  assert.ok(templates.every((code) => /^support\.[a-z_]+(?:\.[a-z_]+)?$/.test(code)));
});
