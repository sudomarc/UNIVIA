import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import {
  LICENSE_TOKEN_PREFIX,
  advanceOnboarding,
  initialOnboardingState,
  probeAuthenticatedAdmin,
  probeCloud,
  probeLocalServer,
  verifyLicenseToken,
  type OnboardingEvent,
  type OnboardingState,
} from "../src/lib/desktop-onboarding.ts";

function base64Url(value: Uint8Array | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

function fixtureLicense(overrides: Record<string, unknown> = {}) {
  const claims = {
    issuer: "univia",
    version: 1,
    licenseId: "lic-synthetic-001",
    schoolId: "school-alpha",
    schoolName: "Institut Alpha",
    issuedAt: "2026-01-01T00:00:00.000Z",
    expiresAt: "2027-01-01T00:00:00.000Z",
    graceDays: 30,
    ...overrides,
  };
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const payload = Buffer.from(JSON.stringify(claims));
  const signature = sign(null, payload, privateKey);
  const publicDer = publicKey.export({ type: "spki", format: "der" }) as Buffer;
  const rawPublicKey = publicDer.subarray(publicDer.length - 32);
  return {
    claims,
    publicKey: base64Url(rawPublicKey),
    token: `${LICENSE_TOKEN_PREFIX}.${base64Url(payload)}.${base64Url(signature)}`,
  };
}

function apply(state: OnboardingState, event: OnboardingEvent): OnboardingState {
  const result = advanceOnboarding(state, event);
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("transition failed");
  return result.state;
}

test("vérifie une licence signée et refuse le mauvais établissement", async () => {
  const fixture = fixtureLicense();
  const valid = await verifyLicenseToken(fixture.token, fixture.publicKey, {
    expectedSchoolId: "school-alpha",
    now: new Date("2026-06-01T00:00:00.000Z"),
  });
  assert.equal(valid.ok, true);
  if (valid.ok) assert.equal(valid.license.status, "active");

  const wrongSchool = await verifyLicenseToken(fixture.token, fixture.publicKey, {
    expectedSchoolId: "school-beta",
  });
  assert.deepEqual(wrongSchool, { ok: false, error: "school_mismatch" });

  const [prefix, payload, signature] = fixture.token.split(".");
  const forged = await verifyLicenseToken(
    `${prefix}.${payload}.${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`,
    fixture.publicKey
  );
  assert.deepEqual(forged, { ok: false, error: "invalid_signature" });
});

test("applique grâce 30 jours puis lecture seule sans supprimer les données", async () => {
  const fixture = fixtureLicense({
    issuedAt: "2025-01-01T00:00:00.000Z",
    expiresAt: "2026-01-01T00:00:00.000Z",
  });
  const grace = await verifyLicenseToken(fixture.token, fixture.publicKey, {
    now: new Date("2026-01-15T00:00:00.000Z"),
  });
  assert.equal(grace.ok, true);
  if (grace.ok) assert.equal(grace.license.status, "grace");

  const readOnly = await verifyLicenseToken(fixture.token, fixture.publicKey, {
    now: new Date("2026-02-01T00:00:00.000Z"),
  });
  assert.equal(readOnly.ok, true);
  if (readOnly.ok) assert.equal(readOnly.license.status, "read_only");

  const revokedFixture = fixtureLicense({
    revokedAt: "2026-01-10T00:00:00.000Z",
  });
  const revoked = await verifyLicenseToken(revokedFixture.token, revokedFixture.publicKey, {
    now: new Date("2026-01-15T00:00:00.000Z"),
  });
  assert.equal(revoked.ok, true);
  if (revoked.ok) assert.equal(revoked.license.status, "revoked");
});

test("la machine d'onboarding interdit de déclarer un environnement ou un compte sans preuve", () => {
  let state = initialOnboardingState();
  assert.equal(advanceOnboarding(state, { type: "cloud_verified" }).ok, false);

  const license = {
    claims: {
      issuer: "univia" as const,
      version: 1 as const,
      licenseId: "lic-synthetic-001",
      schoolId: "school-alpha",
      schoolName: "Institut Alpha",
      issuedAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2027-01-01T00:00:00.000Z",
    },
    fingerprint: "a".repeat(64),
    status: "active" as const,
  };
  state = apply(state, { type: "begin_license" });
  state = apply(state, { type: "license_activated", license });
  state = apply(state, { type: "select_mode", mode: "local" });
  assert.equal(
    advanceOnboarding(state, { type: "cloud_verified" }).ok,
    false,
    "le mode local ne doit jamais basculer silencieusement vers le cloud"
  );
});

test("sonde le serveur local en vérifiant TLS, tenant et protocole", async () => {
  const fetcher: typeof fetch = async (input) => {
    assert.equal(input, "https://server.example.test/.well-known/univia/health");
    return new Response(
      JSON.stringify({
        status: "ok",
        installationId: "install-alpha",
        schoolId: "school-alpha",
        protocolVersion: "1.1",
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };
  const result = await probeLocalServer("https://server.example.test", "school-alpha", fetcher);
  assert.equal(result.ok, true);

  const mismatch = await probeLocalServer(
    "https://server.example.test",
    "school-beta",
    fetcher
  );
  assert.deepEqual(mismatch, { ok: false, error: "school_mismatch" });
  assert.deepEqual(
    await probeLocalServer("http://server.example.test", "school-alpha", fetcher),
    { ok: false, error: "tls_required" }
  );
});

test("les sondes cloud et compte distinguent indisponibilité et session absente", async () => {
  const cloud = await probeCloud("/api/health", async () =>
    new Response(JSON.stringify({ status: "ok" }), { status: 200 })
  );
  assert.equal(cloud.ok, true);

  const auth = await probeAuthenticatedAdmin("/api/auth/context", async () =>
    new Response(null, { status: 401 })
  );
  assert.deepEqual(auth, { ok: false, error: "unauthenticated" });
});
