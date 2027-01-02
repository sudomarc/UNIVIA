import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import {
  LICENSE_TOKEN_PREFIX,
  advanceOnboarding,
  authenticateLocalAdmin,
  calculateLicenseStatusAt,
  initialOnboardingState,
  isValidLocalDnsName,
  probeAuthenticatedAdmin,
  probeCloud,
  probeLocalServer,
  validateOnboardingState,
  validatePasswordChoice,
  verifyLicenseToken,
  verifyRevocationListToken,
  REVOCATION_TOKEN_PREFIX,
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
  state = apply(state, { type: "password_chosen", email: "directeur@alpha.example" });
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

test("l’étape scanner reste facultative et complete_tour/skip_tour mènent à ready", () => {
  const license = {
    claims: {
      issuer: "univia" as const, version: 1 as const, licenseId: "lic-synthetic-001",
      schoolId: "school-alpha", schoolName: "Institut Alpha",
      issuedAt: "2026-01-01T00:00:00.000Z", expiresAt: "2027-01-01T00:00:00.000Z",
    },
    fingerprint: "a".repeat(64), status: "active" as const,
  };
  for (const tourEvent of [{ type: "complete_tour" }, { type: "skip_tour" }] as const) {
    let state = initialOnboardingState();
    state = apply(state, { type: "begin_license" });
    state = apply(state, { type: "license_activated", license });
    state = apply(state, { type: "password_chosen", email: "directeur@alpha.example" });
    state = apply(state, { type: "select_mode", mode: "cloud" });
    state = apply(state, { type: "cloud_verified" });
    state = apply(state, {
      type: "admin_activated",
      admin: { userId: "u1", role: "director", schoolId: "school-alpha" },
    });
    state = apply(state, { type: "readiness_checked" });
    const skippedScanner = apply(state, {
      type: "scanner_setup",
      scanner: {
        status: "skipped",
        verifiedAt: "2026-06-01T00:00:00.000Z",
        baseUrl: "https://univiaschool.vercel.app",
      },
    });
    assert.equal(skippedScanner.scanner?.status, "skipped");
    state = skippedScanner;
    state = apply(state, tourEvent);
    assert.equal(state.step, "ready");
  }
  const legacyState = {
    version: 1,
    step: "readiness_checked",
    mode: "cloud",
    schoolId: "school-alpha",
    schoolName: "Institut Alpha",
    license: {
      fingerprint: "a".repeat(64), expiresAt: "2027-01-01T00:00:00.000Z",
      status: "active", lastVerifiedAt: "2026-06-01T00:00:00.000Z",
    },
    cloud: { lastVerifiedAt: "2026-06-01T00:00:00.000Z" },
    admin: { userId: "u1", role: "director", schoolId: "school-alpha" },
    readinessCheckedAt: "2026-06-01T00:00:00.000Z",
  };
  // Sans mot de passe confirmé côté serveur, jamais de saut d'étape :
  // reprise forcée à l'étape mot de passe (bug 2027-01-02).
  assert.equal(validateOnboardingState(legacyState)?.step, "license_activated");
  assert.equal(validateOnboardingState({ ...legacyState, step: "ready", tour: "skipped" })?.step, "license_activated");
  const confirmed = { ...legacyState, adminEmail: "directeur@alpha.example",
    passwordChosenAt: "2026-06-01T00:00:00.000Z" };
  assert.equal(validateOnboardingState(confirmed)?.step, "readiness_checked");
  assert.equal(validateOnboardingState({ ...confirmed, step: "ready", tour: "skipped" })?.step, "ready");
  // Licence révoquée : activation refusée par la machine.
  let state = apply(initialOnboardingState(), { type: "begin_license" });
  const revoked = advanceOnboarding(state, {
    type: "license_activated",
    license: { ...license, status: "revoked" },
  });
  assert.deepEqual(revoked, { ok: false, error: "license_revoked" });
  // Admin d'une autre école : refusé.
  state = apply(state, { type: "license_activated", license });
  state = apply(state, { type: "password_chosen", email: "directeur@alpha.example" });
  state = apply(state, { type: "select_mode", mode: "cloud" });
  state = apply(state, { type: "cloud_verified" });
  assert.deepEqual(
    advanceOnboarding(state, {
      type: "admin_activated",
      admin: { userId: "u2", role: "director", schoolId: "school-beta" },
    }),
    { ok: false, error: "school_mismatch" }
  );
});

test("signature vérifiée avant school_mismatch (pas d'oracle) + durée bornée", async () => {
  const fixture = fixtureLicense();
  const [prefix, payload, signature] = fixture.token.split(".");
  const forged = `${prefix}.${payload}.${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
  assert.deepEqual(
    await verifyLicenseToken(forged, fixture.publicKey, { expectedSchoolId: "school-beta" }),
    { ok: false, error: "invalid_signature" }
  );
  const tooLong = fixtureLicense({
    issuedAt: "2026-01-01T00:00:00.000Z",
    expiresAt: "2030-01-01T00:00:00.000Z",
  });
  assert.deepEqual(
    await verifyLicenseToken(tooLong.token, tooLong.publicKey, {
      now: new Date("2026-06-01T00:00:00.000Z"),
    }),
    { ok: false, error: "invalid_claims" }
  );
});

test("révocation après émission via liste signée hors ligne", async () => {
  const fixture = fixtureLicense();
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const revocationPayload = Buffer.from(
    JSON.stringify({
      issuer: "univia", version: 1, sequence: 1,
      issuedAt: "2026-06-01T00:00:00.000Z", expiresAt: "2026-06-30T00:00:00.000Z",
      revokedLicenseIds: ["lic-synthetic-001"],
    })
  );
  const revocationToken = `${REVOCATION_TOKEN_PREFIX}.${base64Url(revocationPayload)}.${base64Url(sign(null, revocationPayload, privateKey))}`;
  const publicDer = publicKey.export({ type: "spki", format: "der" }) as Buffer;
  const revocationKey = base64Url(publicDer.subarray(publicDer.length - 32));
  const list = await verifyRevocationListToken(revocationToken, revocationKey, { now: new Date("2026-06-02T00:00:00.000Z") });
  assert.equal(list.ok, true);
  if (!list.ok) throw new Error("revocation list");
  // Même clé publique en production pour licence et révocation ; ici on
  // prouve le mécanisme avec la liste vérifiée injectée.
  const result = await verifyLicenseToken(fixture.token, fixture.publicKey, {
    revokedLicenseIds: list.revokedLicenseIds,
    now: new Date("2026-06-02T00:00:00.000Z"),
  });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.license.status, "revoked");
  const forgedList = await verifyRevocationListToken(revocationToken, fixture.publicKey, { now: new Date("2026-06-02T00:00:00.000Z") });
  assert.equal(forgedList.ok, false);
});

test("sondes : timeout, identifiants URL refusés, protocole borné, admin lié à l'école", async () => {
  const hanging: typeof fetch = (_input, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    });
  assert.deepEqual(
    await probeLocalServer("https://server.example.test", "school-alpha", hanging, { timeoutMs: 20 }),
    { ok: false, error: "unreachable" }
  );
  assert.deepEqual(
    await probeLocalServer("https://user:pass@server.example.test", "school-alpha", hanging),
    { ok: false, error: "invalid_url" }
  );
  const futureProtocol: typeof fetch = async () =>
    new Response(
      JSON.stringify({ status: "ok", installationId: "i1", schoolId: "school-alpha", protocolVersion: "1.99" }),
      { status: 200 }
    );
  assert.deepEqual(
    await probeLocalServer("https://server.example.test", "school-alpha", futureProtocol),
    { ok: false, error: "incompatible" }
  );
  const emptyInstallation: typeof fetch = async () =>
    new Response(
      JSON.stringify({ status: "ok", installationId: "", schoolId: "school-alpha", protocolVersion: "1.0" }),
      { status: 200 }
    );
  assert.deepEqual(
    await probeLocalServer("https://server.example.test", "school-alpha", emptyInstallation),
    { ok: false, error: "invalid_response" }
  );
  const otherSchoolAdmin: typeof fetch = async () =>
    new Response(
      JSON.stringify({ user: { id: "u9" }, role: "director", school: { id: "school-beta" } }),
      { status: 200 }
    );
  assert.deepEqual(
    await probeAuthenticatedAdmin("/api/auth/context", otherSchoolAdmin, {
      expectedSchoolId: "school-alpha",
    }),
    { ok: false, error: "school_mismatch" }
  );
  // Licence liée au code/slug de l'école, compte renvoyant UUID + slug.
  const slugAdmin: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        user: { id: "u1" }, role: "director",
        school: { id: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d", slug: "principal" },
      }),
      { status: 200 }
    );
  assert.deepEqual(
    await probeAuthenticatedAdmin("/api/auth/context", slugAdmin, {
      expectedSchoolId: "PRINCIPAL",
    }),
    { ok: true, userId: "u1", role: "director", email: undefined, schoolId: "PRINCIPAL" }
  );
});

test("état persisté falsifié en ready rejeté ; état complet accepté", () => {
  assert.equal(validateOnboardingState({ version: 1, step: "ready" }), null);
  assert.equal(
    validateOnboardingState({ version: 1, step: "ready", mode: "cloud", schoolId: "school-alpha" }),
    null
  );
  const valid = {
    version: 1, step: "ready", mode: "cloud", schoolId: "school-alpha",
    schoolName: "Institut Alpha",
    license: {
      fingerprint: "a".repeat(64), expiresAt: "2027-01-01T00:00:00.000Z",
      status: "active", lastVerifiedAt: "2026-06-01T00:00:00.000Z",
    },
    cloud: { lastVerifiedAt: "2026-06-01T00:00:00.000Z" },
    admin: { userId: "u1", role: "director", schoolId: "school-alpha" },
    adminEmail: "directeur@alpha.example", passwordChosenAt: "2026-06-01T00:00:00.000Z",
    readinessCheckedAt: "2026-06-01T00:00:00.000Z", tour: "skipped",
  };
  assert.equal(validateOnboardingState(valid)?.step, "ready");
});


test("authentifie un directeur LocalAuth avec un bearer éphémère, sans cookie", async () => {
  const now = new Date("2026-12-30T00:00:00.000Z");
  const token = "A".repeat(43);
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/api/auth/login")) {
      return new Response(JSON.stringify({
        token,
        expiresAt: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
        user: { id: "local-director-1" },
        role: "direction",
        schoolId: "school-alpha",
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({
      user: { id: "local-director-1" },
      role: "director",
      schoolId: "school-alpha",
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  const result = await authenticateLocalAdmin(
    "https://school.example.test",
    "school-alpha",
    "direction",
    "synthetic-password",
    fetcher,
    { now }
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.token, token);
  assert.equal(result.userId, "local-director-1");
  assert.equal(result.role, "director");
  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.init?.credentials, "omit");
  assert.equal(calls[1]?.init?.credentials, "omit");
  assert.equal(new Headers(calls[1]?.init?.headers).get("authorization"), `Bearer ${token}`);
  assert.equal(calls[0]?.url, "https://school.example.test/api/auth/login");
  assert.equal(calls[1]?.url, "https://school.example.test/api/auth/context");
});

test("refuse les comptes locaux non Direction et les sessions d'une autre école", async () => {
  const now = new Date("2026-12-30T00:00:00.000Z");
  const expiresAt = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
  const otherSchool: typeof fetch = async () =>
    new Response(JSON.stringify({
      token: "B".repeat(43),
      expiresAt,
      user: { id: "local-user-2" },
      role: "direction",
      schoolId: "school-beta",
    }), { status: 200 });
  assert.deepEqual(
    await authenticateLocalAdmin(
      "https://school.example.test", "school-alpha", "direction", "synthetic-password", otherSchool, { now }
    ),
    { ok: false, error: "school_mismatch" }
  );

  const accountant: typeof fetch = async () =>
    new Response(JSON.stringify({
      token: "C".repeat(43),
      expiresAt,
      user: { id: "local-user-3" },
      role: "comptabilite",
      schoolId: "school-alpha",
    }), { status: 200 });
  assert.deepEqual(
    await authenticateLocalAdmin(
      "https://school.example.test", "school-alpha", "comptabilite", "synthetic-password", accountant, { now }
    ),
    { ok: false, error: "not_authorized" }
  );
});

test("les identifiants locaux rejetés, URL HTTP et session expirée ne valident jamais le compte", async () => {
  assert.deepEqual(
    await authenticateLocalAdmin(
      "http://school.example.test", "school-alpha", "direction", "synthetic-password",
      async () => { throw new Error("must not fetch"); }
    ),
    { ok: false, error: "tls_required" }
  );

  const rejected: typeof fetch = async () => new Response(JSON.stringify({ error: "invalid_credentials" }), { status: 401 });
  assert.deepEqual(
    await authenticateLocalAdmin(
      "https://school.example.test", "school-alpha", "direction", "wrong-password", rejected
    ),
    { ok: false, error: "invalid_credentials" }
  );

  const now = new Date("2026-12-30T00:00:00.000Z");
  const expired: typeof fetch = async () =>
    new Response(JSON.stringify({
      token: "D".repeat(43),
      expiresAt: new Date(now.getTime() - 1000).toISOString(),
      user: { id: "local-director-4" },
      role: "direction",
      schoolId: "school-alpha",
    }), { status: 200 });
  assert.deepEqual(
    await authenticateLocalAdmin(
      "https://school.example.test", "school-alpha", "direction", "synthetic-password", expired, { now }
    ),
    { ok: false, error: "invalid_response" }
  );
});

test("une session locale perdue fait reculer l'onboarding avant la readiness", () => {
  const license = {
    claims: {
      issuer: "univia" as const, version: 1 as const, licenseId: "lic-synthetic-001",
      schoolId: "school-alpha", schoolName: "Institut Alpha",
      issuedAt: "2026-01-01T00:00:00.000Z", expiresAt: "2027-01-01T00:00:00.000Z",
    },
    fingerprint: "a".repeat(64), status: "active" as const,
  };
  let state = apply(initialOnboardingState(), { type: "begin_license" });
  state = apply(state, { type: "license_activated", license });
  state = apply(state, { type: "password_chosen", email: "directeur@alpha.example" });
  state = apply(state, { type: "select_mode", mode: "local" });
  state = apply(state, { type: "select_local_profile", profile: "dedicated_server" });
  state = apply(state, {
    type: "local_server_verified",
    server: {
      baseUrl: "https://school.example.test",
      installationId: "install-alpha",
      protocolVersion: "1.0",
      lastVerifiedAt: "2026-06-01T00:00:00.000Z",
    },
  });
  state = apply(state, {
    type: "admin_activated",
    admin: { userId: "local-director-1", role: "director", schoolId: "school-alpha" },
  });
  state = apply(state, { type: "readiness_checked" });
  state = apply(state, { type: "skip_tour" });
  assert.equal(state.step, "ready");
  const recovered = advanceOnboarding(state, { type: "local_session_lost" });
  assert.equal(recovered.ok, true);
  if (recovered.ok) {
    assert.equal(recovered.state.step, "local_server_verified");
    assert.equal(recovered.state.admin, undefined);
    assert.equal(recovered.state.readinessCheckedAt, undefined);
    assert.equal(recovered.state.tour, undefined);
  }
});


test("le profil local est obligatoire avant toute validation du serveur", () => {
  const license = {
    claims: {
      issuer: "univia" as const, version: 1 as const, licenseId: "lic-synthetic-002",
      schoolId: "school-alpha", schoolName: "Institut Alpha",
      issuedAt: "2026-01-01T00:00:00.000Z", expiresAt: "2027-01-01T00:00:00.000Z",
    },
    fingerprint: "b".repeat(64), status: "active" as const,
  };
  let state = apply(initialOnboardingState(), { type: "begin_license" });
  state = apply(state, { type: "license_activated", license });
  state = apply(state, { type: "password_chosen", email: "directeur@alpha.example" });
  state = apply(state, { type: "select_mode", mode: "local" });
  assert.deepEqual(
    advanceOnboarding(state, {
      type: "local_server_verified",
      server: {
        baseUrl: "https://school.example.test",
        installationId: "install-alpha",
        protocolVersion: "1.0",
        lastVerifiedAt: new Date().toISOString(),
      },
    }),
    { ok: false, error: "wrong_mode" }
  );
  const selected = advanceOnboarding(state, {
    type: "select_local_profile",
    profile: "this_computer",
  });
  assert.equal(selected.ok, true);
  if (selected.ok) assert.equal(selected.state.localProfile, "this_computer");
});


test("état Local prêt exige un profil local valide et une session métier attestée", () => {
  const valid = {
    version: 1,
    step: "ready",
    mode: "local",
    localProfile: "this_computer",
    schoolId: "school-alpha",
    schoolName: "Institut Alpha",
    license: {
      fingerprint: "a".repeat(64),
      expiresAt: "2027-01-01T00:00:00.000Z",
      status: "active",
      lastVerifiedAt: "2026-06-01T00:00:00.000Z",
    },
    localServer: {
      baseUrl: "https://univia.school.example.test",
      installationId: "install-alpha",
      protocolVersion: "1.0",
      lastVerifiedAt: "2026-06-01T00:00:00.000Z",
    },
    admin: { userId: "director-1", role: "director", schoolId: "school-alpha" },
    adminEmail: "directeur@alpha.example", passwordChosenAt: "2026-06-01T00:00:00.000Z",
    readinessCheckedAt: "2026-06-01T00:00:00.000Z",
    tour: "skipped",
  };
  assert.equal(validateOnboardingState(valid)?.step, "ready");

  const withoutProfile = { ...valid } as Record<string, unknown>;
  delete withoutProfile.localProfile;
  assert.equal(validateOnboardingState(withoutProfile), null);

  assert.equal(
    validateOnboardingState({ ...valid, localProfile: "unknown" }),
    null
  );
  assert.equal(
    validateOnboardingState({ ...valid, localServer: { ...valid.localServer, baseUrl: "http://univia.school.example.test" } }),
    null
  );

  const selected = advanceOnboarding(
    {
      version: 1,
      step: "mode_selected",
      mode: "local",
      schoolId: "school-alpha",
    },
    { type: "select_local_profile", profile: "unexpected" } as unknown as OnboardingEvent
  );
  assert.deepEqual(selected, { ok: false, error: "wrong_mode" });
});


test("le statut de licence Local évolue sans redémarrer le serveur", () => {
  const claims = {
    issuer: "univia" as const,
    version: 1 as const,
    licenseId: "lic-synthetic-005",
    schoolId: "school-alpha",
    schoolName: "Institut Alpha",
    issuedAt: "2026-01-01T00:00:00.000Z",
    expiresAt: "2026-02-01T00:00:00.000Z",
  };
  assert.equal(
    calculateLicenseStatusAt(claims, { now: new Date("2026-01-31T23:59:59.000Z") }),
    "active"
  );
  assert.equal(
    calculateLicenseStatusAt(claims, { now: new Date("2026-02-15T00:00:00.000Z") }),
    "grace"
  );
  assert.equal(
    calculateLicenseStatusAt(claims, { now: new Date("2026-03-04T00:00:00.000Z") }),
    "read_only"
  );
  assert.equal(
    calculateLicenseStatusAt(claims, {
      now: new Date("2026-01-15T00:00:00.000Z"),
      revokedLicenseIds: ["lic-synthetic-005"],
    }),
    "revoked"
  );
});


test("le nom DNS local accepte un domaine de LAN et refuse IP, espaces et labels invalides", () => {
  assert.equal(isValidLocalDnsName("univia.etablissement.local"), true);
  assert.equal(isValidLocalDnsName("UNIVIA-01.CAMPUS.INTERNAL"), true);
  assert.equal(isValidLocalDnsName("127.0.0.1"), false);
  assert.equal(isValidLocalDnsName("univia"), false);
  assert.equal(isValidLocalDnsName("-univia.campus.local"), false);
  assert.equal(isValidLocalDnsName("univia-.campus.local"), false);
  assert.equal(isValidLocalDnsName("univia campus.local"), false);
  assert.equal(isValidLocalDnsName("univia.campus.local."), false);
});

test("après la licence, choisir son mot de passe avant le mode", () => {
  const license = {
    claims: {
      issuer: "univia" as const, version: 1 as const, licenseId: "lic-synthetic-001",
      schoolId: "school-alpha", schoolName: "Institut Alpha",
      issuedAt: "2026-01-01T00:00:00.000Z", expiresAt: "2027-01-01T00:00:00.000Z",
    },
    fingerprint: "a".repeat(64), status: "active" as const,
  };
  let state = initialOnboardingState();
  state = apply(state, { type: "begin_license" });
  state = apply(state, { type: "license_activated", license });
  // Pas de mode avant le mot de passe.
  assert.equal(advanceOnboarding(state, { type: "select_mode", mode: "cloud" }).ok, false);
  state = apply(state, { type: "password_chosen", email: "Directeur@Alpha.example" });
  assert.equal(state.step, "password_chosen");
  assert.equal(state.adminEmail, "directeur@alpha.example");
  assert.equal("password" in state, false);
  state = apply(state, { type: "select_mode", mode: "cloud" });
  assert.equal(state.step, "mode_selected");
  // État persisté valide, sans mot de passe.
  assert.notEqual(validateOnboardingState(state), null);
  assert.equal(validateOnboardingState({ ...state, password: "secret12345" }), null);
});

test("validation simple du mot de passe choisi", () => {
  assert.equal(validatePasswordChoice("court1", "court1"), "too_short");
  assert.equal(validatePasswordChoice("1234567890", "1234567890"), "needs_letter");
  assert.equal(validatePasswordChoice("abcdefghij", "abcdefghij"), "needs_digit");
  assert.equal(validatePasswordChoice("ecole2027x", "ecole2027y"), "mismatch");
  assert.equal(validatePasswordChoice("ecole2027x", "ecole2027x"), null);
});
