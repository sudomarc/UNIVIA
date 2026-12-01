import assert from "node:assert/strict";
import test from "node:test";

import {
  SCHOOL_A,
  SCHOOL_B,
  SCHOOL_C_SUSPENDED,
  SCHOOL_DEMO,
  USER_FIXTURES,
  getUser,
} from "../fixtures/schools.ts";

test("SCHOOL_A has the expected identity and active state", () => {
  assert.equal(SCHOOL_A.id, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  assert.equal(SCHOOL_A.slug, "etablissement-alpha");
  assert.equal(SCHOOL_A.status, "active");
  assert.equal(SCHOOL_A.is_demo, false);
});

test("SCHOOL_B has the expected identity and active state", () => {
  assert.equal(SCHOOL_B.id, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
  assert.equal(SCHOOL_B.slug, "institut-beta");
  assert.equal(SCHOOL_B.status, "active");
  assert.equal(SCHOOL_B.is_demo, false);
});

test("the suspended school remains suspended and non-demo", () => {
  assert.equal(SCHOOL_C_SUSPENDED.status, "suspended");
  assert.equal(SCHOOL_C_SUSPENDED.is_demo, false);
});

test("the demo school is active and explicitly marked as demo", () => {
  assert.equal(SCHOOL_DEMO.is_demo, true);
  assert.equal(SCHOOL_DEMO.status, "active");
});

test("USER_FIXTURES contains the expected roles for each active school", () => {
  assert.equal(USER_FIXTURES.length, 17);

  const alphas = USER_FIXTURES.filter((user) => user.school_slug === SCHOOL_A.slug);
  const betas = USER_FIXTURES.filter((user) => user.school_slug === SCHOOL_B.slug);
  const demoUsers = USER_FIXTURES.filter((user) => user.school_slug === SCHOOL_DEMO.slug);
  const roles = ["director", "admin", "registrar", "accountant", "teacher"] as const;

  assert.equal(alphas.length, roles.length);
  assert.equal(betas.length, roles.length);
  assert.equal(demoUsers.length, roles.length);

  for (const role of roles) {
    assert.ok(alphas.some((user) => user.role === role), `Alpha is missing ${role}`);
    assert.ok(betas.some((user) => user.role === role), `Beta is missing ${role}`);
    assert.ok(demoUsers.some((user) => user.role === role), `Demo school is missing ${role}`);
  }
});

test("the DEV fixture has no school membership", () => {
  const devUser = USER_FIXTURES.find((user) => user.role === "dev");

  assert.ok(devUser);
  assert.equal(devUser.school_id, null);
  assert.equal(devUser.school_slug, null);
  assert.equal(devUser.is_active, true);
});

test("the suspended-school admin fixture is inactive", () => {
  const suspendedAdmin = USER_FIXTURES.find(
    (user) => !user.is_active && user.role === "admin",
  );

  assert.ok(suspendedAdmin);
  assert.equal(suspendedAdmin.school_id, SCHOOL_C_SUSPENDED.id);
  assert.equal(suspendedAdmin.school_slug, SCHOOL_C_SUSPENDED.slug);
});

test("getUser returns the requested role and school fixture", () => {
  const director = getUser("director", SCHOOL_A.slug);

  assert.equal(director.role, "director");
  assert.equal(director.school_slug, SCHOOL_A.slug);
  assert.equal(director.email, "directeur.etablissement-alpha@univia.test");
});

test("getUser rejects an unknown school fixture", () => {
  assert.throws(() => getUser("admin", "unknown-school"), /No user found/);
});
