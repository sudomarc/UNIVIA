import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canUseCachedScannerIdentity,
  parseCachedScannerIdentity,
  parseScannerIdentity,
  resolveScannerIdentityForQueue,
  type ScannerIdentity,
} from "../src/lib/scannerIdentity.ts";

const userId = "11111111-1111-4111-8111-111111111111";
const identity: ScannerIdentity = { userId, schoolSlug: "universite-alpha" };

function readApiSource(): string {
  for (const path of ["src/services/api.ts", "mobile/src/services/api.ts"]) {
    try {
      return readFileSync(path, "utf8");
    } catch {
      // Support running this test from either the package directory or repo root.
    }
  }
  throw new Error("Unable to locate the mobile API service");
}

test("cached scanner identity is accepted only for the matching authenticated user", () => {
  assert.deepEqual(parseCachedScannerIdentity(JSON.stringify(identity), userId), identity);
  assert.equal(
    parseCachedScannerIdentity(
      JSON.stringify(identity),
      "22222222-2222-4222-8222-222222222222"
    ),
    null
  );
});

test("malformed cached school context fails closed", () => {
  assert.equal(parseCachedScannerIdentity("{not-json", userId), null);
  assert.equal(parseScannerIdentity({ userId, schoolSlug: "../other-tenant" }), null);
  assert.equal(parseScannerIdentity({ userId, schoolSlug: 123 }), null);
});

test("only temporary context unavailability permits the offline identity fallback", () => {
  assert.equal(canUseCachedScannerIdentity("school_context_unavailable"), true);
  assert.equal(canUseCachedScannerIdentity("school_context_denied"), false);
  assert.equal(canUseCachedScannerIdentity("other_error"), false);
});

test("offline queue can reuse same-user identity after restart when the server is unreachable", async () => {
  const resolved = await resolveScannerIdentityForQueue(
    userId,
    async () => { throw new Error("school_context_unavailable"); },
    async () => identity
  );

  assert.deepEqual(resolved, identity);
});

test("access denial never falls back to a cached offline identity", async () => {
  let cacheReads = 0;
  const resolved = await resolveScannerIdentityForQueue(
    userId,
    async () => { throw new Error("school_context_denied"); },
    async () => { cacheReads++; return identity; }
  );

  assert.equal(resolved, null);
  assert.equal(cacheReads, 0);
});

test("the offline queue rejects a cached identity belonging to another user", async () => {
  const resolved = await resolveScannerIdentityForQueue(
    userId,
    async () => { throw new Error("school_context_unavailable"); },
    async () => ({ userId: "22222222-2222-4222-8222-222222222222", schoolSlug: "institut-beta" })
  );

  assert.equal(resolved, null);
});

test("the scanner API uses secure cached identity only for temporary context failures", () => {
  const source = readApiSource();
  const start = source.indexOf("export async function identiteScannerCourante()");
  const end = source.indexOf("\nasync function api<", start);
  assert.ok(start >= 0 && end > start, "scanner identity resolver must exist");
  const resolver = source.slice(start, end);

  assert.match(resolver, /resolveScannerIdentityForQueue/);
  assert.match(resolver, /loadScannerIdentity/);
  assert.match(source, /response\.status === 401 \|\| response\.status === 403/);
  assert.match(source, /school_context_denied/);
});
