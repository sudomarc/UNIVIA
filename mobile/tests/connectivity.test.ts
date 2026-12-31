import { test } from "node:test";
import assert from "node:assert/strict";
import { probeServerAvailability } from "../src/lib/connectivity.ts";

test("server probe uses HEAD and reports a successful backend response", async () => {
  let method: string | undefined;
  const reachable = await probeServerAvailability(
    "https://api.example.test",
    async (_url, init) => {
      method = init.method;
      return { ok: true };
    },
    100
  );

  assert.equal(method, "HEAD");
  assert.equal(reachable, true);
});

test("server probe reports non-success responses and request errors as unavailable", async () => {
  assert.equal(
    await probeServerAvailability("https://api.example.test", async () => ({ ok: false }), 100),
    false
  );
  assert.equal(
    await probeServerAvailability("https://api.example.test", async () => {
      throw new Error("offline");
    }, 100),
    false
  );
});

test("server probe returns unavailable at its deadline even if fetch ignores abort", async () => {
  let signal: AbortSignal | undefined;
  const startedAt = Date.now();
  const reachable = await probeServerAvailability(
    "https://api.example.test",
    async (_url, init) => {
      signal = init.signal;
      return await new Promise<{ ok: boolean }>(() => {});
    },
    5
  );

  assert.equal(reachable, false);
  assert.equal(signal?.aborted, true);
  assert.ok(Date.now() - startedAt < 500);
});
