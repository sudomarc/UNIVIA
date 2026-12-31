import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { expireSessionWithoutPurge, logoutAndPurge } from "../src/lib/logout.ts";
import { serialiserMutation } from "../src/lib/serialMutation.ts";

function readAuthSource(): string {
  for (const path of ["src/services/auth.ts", "mobile/src/services/auth.ts"]) {
    try {
      return readFileSync(path, "utf8");
    } catch {
      // Support running this test from either the package directory or repo root.
    }
  }
  throw new Error("Unable to locate the mobile auth service");
}

test("logout purges local data after attempting to sign out", async () => {
  const calls: string[] = [];

  await logoutAndPurge(
    async () => { calls.push("signout"); },
    async () => { calls.push("purge"); }
  );

  assert.deepEqual(calls, ["signout", "purge"]);
});

test("logout still purges local data if remote/session signout fails", async () => {
  let purged = false;

  await logoutAndPurge(
    async () => { throw new Error("signout unavailable"); },
    async () => { purged = true; }
  );

  assert.equal(purged, true);
});

test("logout reports a local purge failure instead of hiding it", async () => {
  await assert.rejects(
    logoutAndPurge(
      async () => undefined,
      async () => { throw new Error("storage unavailable"); }
    ),
    /storage unavailable/
  );
});

test("auth logout is wired to the queue purge operation", () => {
  const source = readAuthSource();
  const start = source.indexOf("export async function logout(): Promise<void> {");
  const end = source.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start, "auth logout implementation must exist");
  const implementation = source.slice(start, end);

  assert.match(implementation, /logoutAndPurge/);
  assert.match(implementation, /purgeEncryptedQueueData/);
});

test("queue mutations and logout purge share a serialized executor", async () => {
  const calls: string[] = [];
  let releaseFirst: (() => void) | undefined;
  const first = serialiserMutation(async () => {
    calls.push("write-start");
    await new Promise<void>((resolve) => { releaseFirst = resolve; });
    calls.push("write-end");
  });
  const purge = serialiserMutation(async () => { calls.push("purge"); });

  await Promise.resolve();
  assert.deepEqual(calls, ["write-start"]);
  releaseFirst?.();
  await Promise.all([first, purge]);
  assert.deepEqual(calls, ["write-start", "write-end", "purge"]);

  const paths = ["src/store/scan.ts", "mobile/src/store/scan.ts"];
  let source: string | null = null;
  for (const path of paths) {
    try {
      source = readFileSync(path, "utf8");
      break;
    } catch {
      // Support running this test from either the package directory or repo root.
    }
  }
  assert.ok(source, "Unable to locate the mobile scan store");
  assert.match(source, /serialiserMutation/);
});

test("the purge revokes its key and removes sync metadata and cached identity", () => {
  const paths = ["src/services/encryptedQueue.ts", "mobile/src/services/encryptedQueue.ts"];
  let source: string | null = null;
  for (const path of paths) {
    try {
      source = readFileSync(path, "utf8");
      break;
    } catch {
      // Support running this test from either the package directory or repo root.
    }
  }
  assert.ok(source, "Unable to locate the encrypted queue service");
  const start = source.indexOf("export async function purgeEncryptedQueueData(): Promise<void> {");
  const end = source.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start, "encrypted data purge implementation must exist");
  const implementation = source.slice(start, end);

  assert.match(implementation, /store\.revokeKey\(\)/);
  assert.match(implementation, /EncryptedSyncStore\.remove\(\)/);
  assert.match(implementation, /clearScannerIdentity\(\)/);
  assert.match(implementation, /LEGACY_QUEUE_KEY/);
  assert.match(implementation, /serialiserMutation/);
});

test("an expired session signs out without purging queued scans", async () => {
  const calls: string[] = [];
  await expireSessionWithoutPurge(async () => { calls.push("signout"); });
  assert.deepEqual(calls, ["signout"]);

  const source = readAuthSource();
  assert.match(source, /expireSessionWithoutPurge/);
  const start = source.indexOf("export async function expireSession(): Promise<void> {");
  const end = source.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start, "expireSession implementation must exist");
  assert.doesNotMatch(source.slice(start, end), /purgeEncryptedQueueData/);
});
