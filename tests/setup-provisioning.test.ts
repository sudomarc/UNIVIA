import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import type { LicenseClaims } from "../src/lib/desktop-onboarding.ts";
import {
  provisionSetupSchoolAndDirector,
  type SetupAuditEvent,
  type SetupAuthUser,
  type SetupMembership,
  type SetupProvisioningRepository,
  type SetupSchool,
} from "../src/lib/setup-provisioning.ts";

const claims: LicenseClaims = {
  issuer: "univia",
  version: 1,
  licenseId: "licence-test-001",
  schoolId: "ECOLE-042",
  schoolSlug: "ECOLE-042",
  schoolName: "Institut Synthétique",
  issuedAt: "2027-01-02T00:00:00.000Z",
  expiresAt: "2028-01-02T00:00:00.000Z",
  graceDays: 30,
};

class FakeRepo implements SetupProvisioningRepository<{ token: string }> {
  schools: SetupSchool[] = [];
  users: Array<SetupAuthUser & { password: string }> = [];
  memberships: SetupMembership[] = [];
  audits: SetupAuditEvent[] = [];
  nextUser = 1;

  async findSchoolCandidates({ slug, id }: { slug: string; id: string | null }) {
    return this.schools.filter((school) => school.slug === slug || school.id === id);
  }
  async createSchool(school: SetupSchool) {
    if (this.schools.some((item) => item.id === school.id || item.slug === school.slug)) {
      throw new Error("duplicate");
    }
    this.schools.push(school);
    return school;
  }
  async listLeadershipMemberships(schoolId: string) {
    return this.memberships.filter(
      (item) => item.school_id === schoolId && ["director", "admin"].includes(item.role),
    );
  }
  async findMembershipByUser(userId: string) {
    return this.memberships.find((item) => item.user_id === userId) ?? null;
  }
  async getUserById(userId: string) {
    return this.users.find((item) => item.id === userId) ?? null;
  }
  async findUserByEmail(email: string) {
    return this.users.find((item) => item.email === email) ?? null;
  }
  async createUser(input: { email: string; password: string; school: SetupSchool; now: string }) {
    if (this.users.some((item) => item.email === input.email)) throw new Error("duplicate");
    const user = {
      id: `user-${this.nextUser++}`,
      email: input.email,
      password: input.password,
      last_sign_in_at: null,
      app_metadata: { password_chosen_at: input.now },
    };
    this.users.push(user);
    return user;
  }
  async setUserPassword(user: SetupAuthUser, password: string, now: string) {
    const stored = this.users.find((item) => item.id === user.id);
    assert.ok(stored);
    stored.password = password;
    stored.app_metadata = { must_change_password: false, password_chosen_at: now };
  }
  async createMembership(membership: SetupMembership) {
    if (this.memberships.some((item) => item.user_id === membership.user_id)) {
      throw new Error("duplicate");
    }
    this.memberships.push(membership);
  }
  async verifyPassword(email: string, password: string) {
    const user = this.users.find((item) => item.email === email && item.password === password);
    if (!user) return null;
    user.last_sign_in_at = "2027-01-02T00:01:00.000Z";
    return { token: "session-test" };
  }
  async audit(event: SetupAuditEvent) {
    this.audits.push(event);
  }
}

function provision(repo: FakeRepo, password = "Motdepasse1", email = "directeur@example.test") {
  return provisionSetupSchoolAndDirector(repo, {
    claims,
    email,
    password,
    now: new Date("2027-01-02T00:00:00.000Z"),
    newSchoolId: () => "33333333-3333-4333-8333-333333333333",
  });
}

test("licence valide : école absente et directeur absent sont créés, session ouverte", async () => {
  const repo = new FakeRepo();
  const result = await provision(repo);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.createdSchool, true);
  assert.equal(result.createdAccount, true);
  assert.equal(result.school.slug, "ecole-042");
  assert.equal(result.school.name, "Institut Synthétique");
  assert.equal(result.school.is_demo, false);
  assert.deepEqual(repo.memberships, [{
    user_id: "user-1",
    school_id: result.school.id,
    role: "director",
    status: "active",
  }]);
  assert.ok(result.session);
  assert.deepEqual(repo.audits.map((event) => event.actor_role), ["setup:licence", "setup:licence"]);
});

test("reprise idempotente : aucun doublon école, compte ou membership", async () => {
  const repo = new FakeRepo();
  assert.equal((await provision(repo)).ok, true);
  const retry = await provision(repo);
  assert.equal(retry.ok, true);
  if (retry.ok) assert.equal(retry.alreadyReady, true);
  assert.equal(repo.schools.length, 1);
  assert.equal(repo.users.length, 1);
  assert.equal(repo.memberships.length, 1);
});

test("compte déjà actif : la licence seule ne réinitialise pas le mot de passe", async () => {
  const repo = new FakeRepo();
  assert.equal((await provision(repo)).ok, true);
  const result = await provision(repo, "Autremotdepasse2");
  assert.deepEqual(result, { ok: false, error: "compte_deja_active", status: 409 });
  assert.equal(repo.users[0].password, "Motdepasse1");
});

test("compte en attente sans membership : mot de passe posé et directeur rattaché", async () => {
  const repo = new FakeRepo();
  repo.users.push({
    id: "pending-1",
    email: "directeur@example.test",
    password: "temporaire",
    last_sign_in_at: null,
    app_metadata: { must_change_password: true },
  });
  const result = await provision(repo);
  assert.equal(result.ok, true);
  assert.equal(repo.users[0].password, "Motdepasse1");
  assert.equal(repo.memberships[0].role, "director");
});

test("compte d'une autre école et slug réservé : refus sans écrasement", async () => {
  const repo = new FakeRepo();
  repo.schools.push({
    id: "autre", name: "Autre", slug: "autre", status: "active", is_demo: false,
  });
  repo.users.push({
    id: "pending-1", email: "directeur@example.test", password: "temporaire",
    last_sign_in_at: null, app_metadata: { must_change_password: true },
  });
  repo.memberships.push({
    user_id: "pending-1", school_id: "autre", role: "director", status: "active",
  });
  assert.deepEqual(await provision(repo), {
    ok: false, error: "compte_autre_etablissement", status: 409,
  });

  const reserved = await provisionSetupSchoolAndDirector(new FakeRepo(), {
    claims: { ...claims, schoolId: "admin", schoolSlug: "admin" },
    email: "directeur@example.test",
    password: "Motdepasse1",
    newSchoolId: () => "33333333-3333-4333-8333-333333333333",
  });
  assert.deepEqual(reserved, {
    ok: false, error: "slug_etablissement_reserve", status: 400,
  });
});

test("route : révocation et registre sont vérifiés avant toute création", () => {
  const route = readFileSync("src/app/api/setup/password/route.ts", "utf8");
  const revocation = route.indexOf("configuredRevocationList()");
  const online = route.indexOf("verifyLicenceOnline(");
  const provision = route.indexOf("provisionSetupSchoolAndDirector(repo");
  assert.ok(revocation >= 0 && online > revocation && provision > online);
});
