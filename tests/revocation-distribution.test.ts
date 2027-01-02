import assert from "node:assert/strict";
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  fetchRevocationList,
  REVOCATION_TOKEN_PREFIX,
  revocationListFreshness,
  verifyRevocationListToken,
} from "../src/lib/desktop-onboarding.ts";
import { configuredRevocationList, verifyLicenceOnline } from "../src/lib/revocation-distribution.ts";
import { RevocationCache } from "../desktop/revocation-cache.ts";

const NOW = new Date("2026-06-15T12:00:00.000Z");

function b64url(bytes: Buffer): string {
  return bytes.toString("base64url");
}

function makeKey() {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const der = publicKey.export({ type: "spki", format: "der" }) as Buffer;
  return { privateKey, publicKeyB64: b64url(der.subarray(der.length - 32)) };
}

function makeList(
  privateKey: KeyObject,
  overrides: Record<string, unknown> = {}
): string {
  const payload = Buffer.from(
    JSON.stringify({
      issuer: "univia",
      version: 1,
      sequence: 2,
      issuedAt: "2026-06-10T00:00:00.000Z",
      expiresAt: "2026-07-10T00:00:00.000Z",
      revokedLicenseIds: ["lic-synthetic-revoked"],
      ...overrides,
    })
  );
  return `${REVOCATION_TOKEN_PREFIX}.${b64url(payload)}.${b64url(sign(null, payload, privateKey))}`;
}

test("#646 liste signée versionnée : signature, séquence, expiration, validité bornée", async () => {
  const { privateKey, publicKeyB64 } = makeKey();
  const ok = await verifyRevocationListToken(makeList(privateKey), publicKeyB64, { now: NOW });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.list.sequence, 2);
    assert.deepEqual(ok.revokedLicenseIds, ["lic-synthetic-revoked"]);
    assert.equal(revocationListFreshness(ok.list, NOW), "fresh");
    assert.equal(
      revocationListFreshness(ok.list, new Date("2026-07-11T00:00:00.000Z")),
      "expired"
    );
  }
  // Expirée, trop longue, future, sans séquence : refusées.
  for (const overrides of [
    { issuedAt: "2026-05-01T00:00:00.000Z", expiresAt: "2026-05-20T00:00:00.000Z" },
    { expiresAt: "2026-12-31T00:00:00.000Z" },
    { issuedAt: "2026-06-20T00:00:00.000Z", expiresAt: "2026-07-20T00:00:00.000Z" },
    { sequence: 0 },
    { revokedLicenseIds: ["lic-synthetic-revoked", "lic-synthetic-revoked"] },
  ]) {
    const result = await verifyRevocationListToken(
      makeList(privateKey, overrides),
      publicKeyB64,
      { now: NOW }
    );
    assert.equal(result.ok, false, JSON.stringify(overrides));
  }
  const expired = await verifyRevocationListToken(
    makeList(privateKey, {
      issuedAt: "2026-05-01T00:00:00.000Z",
      expiresAt: "2026-05-20T00:00:00.000Z",
    }),
    publicKeyB64,
    { now: NOW }
  );
  assert.deepEqual(expired, { ok: false, error: "revocation_expired" });
});

test("#646 anti-rollback : séquence ou horodatage qui recule, même séquence autre contenu", async () => {
  const { privateKey, publicKeyB64 } = makeKey();
  const current = await verifyRevocationListToken(makeList(privateKey), publicKeyB64, { now: NOW });
  assert.equal(current.ok, true);
  if (!current.ok) return;
  const older = await verifyRevocationListToken(
    makeList(privateKey, { sequence: 1, issuedAt: "2026-06-01T00:00:00.000Z" }),
    publicKeyB64,
    { now: NOW, cached: current.list }
  );
  assert.deepEqual(older, { ok: false, error: "revocation_rollback" });
  const sameSequenceOtherContent = await verifyRevocationListToken(
    makeList(privateKey, { revokedLicenseIds: [] }),
    publicKeyB64,
    { now: NOW, cached: current.list }
  );
  assert.deepEqual(sameSequenceOtherContent, { ok: false, error: "revocation_rollback" });
  const newer = await verifyRevocationListToken(
    makeList(privateKey, { sequence: 3, issuedAt: "2026-06-14T00:00:00.000Z" }),
    publicKeyB64,
    { now: NOW, cached: current.list }
  );
  assert.equal(newer.ok, true);
});

test("#646 rotation de clé : transition deux clés publiques, ancienne retirée refusée", async () => {
  const oldKey = makeKey();
  const newKey = makeKey();
  const signedByNew = makeList(newKey.privateKey);
  const during = await verifyRevocationListToken(
    signedByNew,
    [oldKey.publicKeyB64, newKey.publicKeyB64],
    { now: NOW }
  );
  assert.equal(during.ok, true);
  const beforeRotation = await verifyRevocationListToken(signedByNew, oldKey.publicKeyB64, {
    now: NOW,
  });
  assert.deepEqual(beforeRotation, { ok: false, error: "invalid_signature" });
});

test("#646 fetch officiel : réseau, hors ligne sur cache frais, échec fermé sans cache frais", async () => {
  const { privateKey, publicKeyB64 } = makeKey();
  const token = makeList(privateKey);
  const online: typeof fetch = async () =>
    new Response(JSON.stringify({ token, sequence: 2 }), { status: 200 });
  const fetched = await fetchRevocationList({
    endpoint: "https://univiaschool.vercel.app/api/license/revocation",
    fetcher: online,
    publicKey: publicKeyB64,
    now: NOW,
  });
  assert.equal(fetched.ok, true);
  if (!fetched.ok) return;
  assert.equal(fetched.source, "network");

  const offline: typeof fetch = async () => {
    throw new Error("offline");
  };
  const fromCache = await fetchRevocationList({
    endpoint: "https://univiaschool.vercel.app/api/license/revocation",
    fetcher: offline,
    publicKey: publicKeyB64,
    cached: fetched.list,
    now: NOW,
  });
  assert.equal(fromCache.ok, true);
  if (fromCache.ok) assert.equal(fromCache.source, "cache");

  const noCache = await fetchRevocationList({
    endpoint: "https://univiaschool.vercel.app/api/license/revocation",
    fetcher: offline,
    publicKey: publicKeyB64,
    now: NOW,
  });
  assert.equal(noCache.ok, false);

  // Rollback servi par le réseau : le cache frais gagne, jamais écrasé.
  const rollbackToken = makeList(privateKey, {
    sequence: 1,
    issuedAt: "2026-06-01T00:00:00.000Z",
    revokedLicenseIds: [],
  });
  const rollbackFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ token: rollbackToken }), { status: 200 });
  const protectedResult = await fetchRevocationList({
    endpoint: "https://univiaschool.vercel.app/api/license/revocation",
    fetcher: rollbackFetch,
    publicKey: publicKeyB64,
    cached: fetched.list,
    now: NOW,
  });
  assert.equal(protectedResult.ok, true);
  if (protectedResult.ok) assert.equal(protectedResult.list.sequence, 2);

  // Endpoint non TLS refusé.
  const insecure = await fetchRevocationList({
    endpoint: "http://example.test/api/license/revocation",
    fetcher: online,
    publicKey: publicKeyB64,
    now: NOW,
  });
  assert.equal(insecure.ok, false);
});

test("#646 cache disque serveur local : persistance, anti-rollback, refresh hors ligne", async () => {
  const directory = mkdtempSync(join(tmpdir(), "univia-revocation-"));
  try {
    const { privateKey, publicKeyB64 } = makeKey();
    const cache = new RevocationCache(directory, publicKeyB64);
    assert.equal(await cache.load(), null);
    assert.equal(cache.freshness(NOW), "missing");
    assert.equal(await cache.seed(makeList(privateKey), NOW), true);
    assert.equal(cache.freshness(NOW), "fresh");
    assert.deepEqual(cache.revokedLicenseIds(), ["lic-synthetic-revoked"]);
    // Rollback refusé, copie disque intacte et revérifiée au rechargement.
    assert.equal(
      await cache.seed(
        makeList(privateKey, { sequence: 1, issuedAt: "2026-06-01T00:00:00.000Z", revokedLicenseIds: [] }),
        NOW
      ),
      false
    );
    const reloaded = new RevocationCache(directory, publicKeyB64);
    const loaded = await reloaded.load();
    assert.equal(loaded?.sequence, 2);
    // Hors ligne : la copie fraîche continue de servir.
    const offline = await reloaded.refresh(
      "https://univiaschool.vercel.app/api/license/revocation",
      {
        fetcher: async () => {
          throw new Error("offline");
        },
        now: NOW,
      }
    );
    assert.deepEqual(offline, { ok: true, freshness: "fresh", source: "cache" });
    // Après expiration sans refresh : fraîcheur expired (lecture seule).
    assert.equal(reloaded.freshness(new Date("2026-07-11T00:00:00.000Z")), "expired");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("#646 source serveur : absente/invalide jamais servie, aucune variable publique", async () => {
  const unreachable = (async () => { throw new Error("offline"); }) as typeof fetch;
  assert.deepEqual(
    await configuredRevocationList({}, NOW, { fetcher: unreachable }),
    { ok: false, error: "unreachable" }
  );
  assert.deepEqual(
    await configuredRevocationList(
      { UNIVIA_REVOCATION_LIST_TOKEN: "UNIVIA-REV1.x.y" }, NOW, { fetcher: unreachable }),
    { ok: false, error: "unreachable" }
  );
  const route = readFileSync("src/app/api/license/revocation/route.ts", "utf8");
  assert.match(route, /configuredRevocationList/);
  assert.match(route, /503/);
  assert.doesNotMatch(route, /NEXT_PUBLIC|PRIVATE|service_role/i);
  const setup = readFileSync("src/app/setup/SetupClient.tsx", "utf8");
  assert.doesNotMatch(setup, /NEXT_PUBLIC_UNIVIA_REVOCATION_LIST/);
  assert.match(setup, /fetchRevocationList/);
  assert.match(setup, /createBrowserRevocationCache/);
  const server = readFileSync("desktop/local-server.ts", "utf8");
  assert.match(server, /revocation_recheck/);
  assert.match(server, /REVOCATION_LIST_OFFICIAL_URL/);
  assert.match(server, /revocationCache\.freshness\(\) === "fresh" \? status : "read_only"/);
  const cacheSource = readFileSync("desktop/revocation-cache.ts", "utf8");
  assert.match(cacheSource, /0o600/);
  assert.ok(statSync("desktop/revocation-cache.ts").isFile());
});

test("révocation: repli admin Carbone signé quand la variable Vercel est absente", async () => {
  const { privateKey, publicKeyB64 } = makeKey();
  const token = makeList(privateKey);
  let seenUrl = "";
  const fetcher = (async (input: string) => {
    seenUrl = String(input);
    return new Response(JSON.stringify({ token, sequence: 2 }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  const ok = await configuredRevocationList({}, NOW, { fetcher, publicKeys: publicKeyB64 });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(ok.list.revokedLicenseIds, ["lic-synthetic-revoked"]);
  assert.match(seenUrl, /^https:\/\/admin\.carbone-tech\.online\//);
  // Jeton falsifié (autre clé) : refusé, jamais servi.
  const other = makeKey();
  const forged = makeList(other.privateKey);
  const badFetcher = (async () => new Response(JSON.stringify({ token: forged }), {
    status: 200, headers: { "content-type": "application/json" },
  })) as typeof fetch;
  assert.deepEqual(
    await configuredRevocationList({}, NOW, { fetcher: badFetcher, publicKeys: publicKeyB64 }),
    { ok: false, error: "invalid" }
  );
  // URL non HTTPS : refusée sans appel.
  assert.deepEqual(
    await configuredRevocationList(
      { UNIVIA_REVOCATION_LIST_URL: "http://admin.example.test/list" }, NOW,
      { fetcher, publicKeys: publicKeyB64 }),
    { ok: false, error: "not_configured" }
  );
});

test("double vérification en ligne : valide acceptée, révoquée/inconnue/injoignable refusées", async () => {
  const fake = (status: number, body: unknown) => (async () =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as typeof fetch;
  const ok = await verifyLicenceOnline("UNIVIA1.x.y", {}, { fetcher: fake(200, { ok: true, state: "active" }) });
  assert.deepEqual(ok, { ok: true, state: "active" });
  const revoked = await verifyLicenceOnline("UNIVIA1.x.y", {}, { fetcher: fake(403, { ok: false, state: "revoquee" }) });
  assert.deepEqual(revoked, { ok: false, error: "revoked" });
  const unknown = await verifyLicenceOnline("UNIVIA1.x.y", {}, { fetcher: fake(403, { ok: false, state: "inconnue" }) });
  assert.deepEqual(unknown, { ok: false, error: "unknown" });
  const down = await verifyLicenceOnline("UNIVIA1.x.y", {},
    { fetcher: (async () => { throw new Error("offline"); }) as typeof fetch });
  assert.deepEqual(down, { ok: false, error: "unreachable" });
  const http = await verifyLicenceOnline("UNIVIA1.x.y",
    { UNIVIA_LICENCE_VERIFY_URL: "http://admin.example/api/licence/verify" },
    { fetcher: fake(200, { ok: true, state: "active" }) });
  assert.deepEqual(http, { ok: false, error: "unreachable" });
});
