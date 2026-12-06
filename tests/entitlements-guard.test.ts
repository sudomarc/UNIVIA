import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateSubscriptionStatus,
  ENTITLEMENT_GRACE_PERIOD_DAYS,
  capabilityToModule,
} from "../src/lib/entitlement-rules.ts";

const now = new Date("2026-12-06T12:00:00.000Z");
const day = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(now.getTime() - n * day).toISOString();
const daysFromNow = (n: number) => new Date(now.getTime() + n * day).toISOString();

test("active subscriptions are active through their paid period end", () => {
  const result = calculateSubscriptionStatus({ status: "active", current_period_end: daysFromNow(1) }, now);
  assert.equal(result.status, "active");
  assert.equal(result.isActive, true);
  assert.equal(result.isInGracePeriod, false);
});

test("trial uses the earlier of trial_end and current_period_end", () => {
  const result = calculateSubscriptionStatus({
    status: "trial",
    trial_end: daysFromNow(2),
    current_period_end: daysFromNow(20),
  }, now);
  assert.equal(result.status, "trial");
  assert.equal(result.periodEndsAt, daysFromNow(2));
});

test("past_due has access until its paid period ends", () => {
  const result = calculateSubscriptionStatus({ status: "past_due", current_period_end: daysFromNow(1) }, now);
  assert.equal(result.status, "past_due");
  assert.equal(result.isActive, true);
});

test("database status paused is normalized to suspended regardless of future dates", () => {
  const result = calculateSubscriptionStatus({ status: "paused", current_period_end: daysFromNow(30) }, now);
  assert.equal(result.status, "suspended");
  assert.equal(result.isActive, false);
  assert.equal(result.isInGracePeriod, false);
});

test("grace is available through exactly seven days after expiry", () => {
  const result = calculateSubscriptionStatus({ status: "active", current_period_end: daysAgo(7) }, now);
  assert.equal(ENTITLEMENT_GRACE_PERIOD_DAYS, 7);
  assert.equal(result.status, "grace_period");
  assert.equal(result.isInGracePeriod, true);
});

test("access is suspended immediately after the seven-day grace boundary", () => {
  const result = calculateSubscriptionStatus({
    status: "active",
    current_period_end: new Date(now.getTime() - 7 * day - 1).toISOString(),
  }, now);
  assert.equal(result.status, "suspended");
  assert.equal(result.isActive, false);
  assert.equal(result.isInGracePeriod, false);
});

test("cancelled subscriptions do not regain access because of a future period end", () => {
  const result = calculateSubscriptionStatus({ status: "cancelled", current_period_end: daysFromNow(30) }, now);
  assert.equal(result.status, "cancelled");
  assert.equal(result.isActive, false);
});

test("missing and malformed subscription data fails closed", () => {
  assert.equal(calculateSubscriptionStatus(null, now).status, "suspended");
  assert.equal(calculateSubscriptionStatus({ status: "active", current_period_end: "not-a-date" }, now).isActive, false);
});

test("capabilities map to a module without granting the capability", () => {
  const cases = [
    ["school_read", "core"],
    ["academic_read", "academic"],
    ["academic_write", "academic"],
    ["teacher_workspace", "academic"],
    ["finance_read", "finance"],
    ["finance_write", "finance"],
    ["student_finance_read", "finance"],
    ["admissions_read", "admissions"],
    ["admissions_write", "admissions"],
  ] as const;
  for (const [capability, moduleCode] of cases) assert.equal(capabilityToModule(capability), moduleCode);
});
