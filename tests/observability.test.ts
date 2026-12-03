import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SYNTHETIC_ALERT_RULES,
  createSyntheticCorrelationId,
  evaluateAlertRule,
  isObservabilityEventType,
  isSafeCorrelationId,
  sanitizeObservabilityDetails,
} from "../src/lib/observability.ts";

test("les types d'événements observables sont strictement allowlistés", () => {
  assert.ok(isObservabilityEventType("api.error"));
  assert.ok(isObservabilityEventType("scan.sync_failed"));
  assert.ok(!isObservabilityEventType("database.raw_row"));
  assert.ok(!isObservabilityEventType("student_name"));
});

test("les identifiants de corrélation sont des UUID sans données personnelles", () => {
  const correlationId = createSyntheticCorrelationId("ci-synthetic");
  assert.ok(isSafeCorrelationId(correlationId));
  assert.ok(!isSafeCorrelationId("student@example.test"));
});

test("les détails sensibles sont retirés avant journalisation", () => {
  const sanitized = sanitizeObservabilityDetails({
    route: "/api/scan",
    status: 500,
    student_id: "real-uuid",
    email: "student@example.test",
    code_qr: "QR-REAL",
  });
  assert.deepEqual(sanitized, { route: "/api/scan", status: 500 });
});

test("les règles d'alerte synthétiques déclenchent uniquement leur seuil", () => {
  const rule = DEFAULT_SYNTHETIC_ALERT_RULES[0];
  assert.equal(evaluateAlertRule(rule, 9), "not_triggered");
  assert.equal(evaluateAlertRule(rule, 10), "triggered");
  assert.throws(() => evaluateAlertRule(rule, -1), /matchingEventCount invalide/);
});
