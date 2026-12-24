import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LocalEventStore } from "../desktop/local-store.ts";
import { createLocalHealthServer } from "../desktop/local-server.ts";
import { syncPending } from "../desktop/sync-worker.ts";

function event(eventId: string) {
  return {
    eventId,
    schoolId: "school-alpha",
    type: "student.updated",
    payload: { synthetic: true, value: eventId },
    createdAt: "2026-12-24T08:00:00.000Z",
  };
}

async function withStore<T>(
  callback: (store: LocalEventStore, directory: string) => T | Promise<T>
): Promise<T> {
  const directory = mkdtempSync(join(tmpdir(), "univia-local-"));
  const store = new LocalEventStore(directory, "school-alpha", "install-alpha");
  try {
    return await callback(store, directory);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

test("SQLite WAL outbox est durable et idempotente par eventId", async () => {
  await withStore((store, directory) => {
    assert.equal(store.enqueue(event("event-0001")), true);
    assert.equal(store.enqueue(event("event-0001")), false);
    assert.equal(store.pending().length, 1);
    store.close();

    const restarted = new LocalEventStore(directory, "school-alpha");
    assert.equal(restarted.installationId, "install-alpha");
    assert.equal(restarted.pending()[0]?.eventId, "event-0001");
    restarted.close();
    assert.throws(() => new LocalEventStore(directory, "school-beta"), /school_mismatch/);
  });
});

test("une coupure cloud laisse la file intacte et la reprise accuse une seule fois", async () => {
  await withStore(async (store) => {
    store.enqueue(event("event-0002"));
    let calls = 0;
    const failingSink = {
      push: async () => {
        calls += 1;
        throw new Error("network_down");
      },
    };
    const failed = await syncPending(store, failingSink);
    assert.deepEqual(failed, {
      ok: false,
      sent: 0,
      remaining: 1,
      error: "cloud_unavailable",
    });
    assert.equal(calls, 1);

    const acceptedIds: string[] = [];
    const success = await syncPending(store, {
      push: async ({ schoolId, events }) => {
        assert.equal(schoolId, "school-alpha");
        acceptedIds.push(...events.map((item) => item.eventId));
        return { acceptedEventIds: events.map((item) => item.eventId) };
      },
    });
    assert.deepEqual(success, { ok: true, sent: 1, remaining: 0 });
    assert.deepEqual(acceptedIds, ["event-0002"]);
  });
});

test("un accusé cloud étranger ne peut pas vider l'outbox locale", async () => {
  await withStore(async (store) => {
    store.enqueue(event("event-0003"));
    const result = await syncPending(store, {
      push: async () => ({ acceptedEventIds: ["event-foreign"] }),
    });
    assert.deepEqual(result, {
      ok: false,
      sent: 0,
      remaining: 1,
      error: "invalid_ack",
    });
    assert.equal(store.pending()[0]?.eventId, "event-0003");
  });
});

test("le diagnostic du serveur local expose une identité persistante et le tenant", async () => {
  const directory = mkdtempSync(join(tmpdir(), "univia-health-"));
  const { server, store } = createLocalHealthServer({
    dataDirectory: directory,
    schoolId: "school-alpha",
    schoolName: "Institut Alpha",
    installationId: "install-health",
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const response = await fetch(`http://127.0.0.1:${address.port}/.well-known/univia/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: "ok",
      installationId: "install-health",
      schoolId: "school-alpha",
      schoolName: "Institut Alpha",
      protocolVersion: "1.0",
      capabilities: ["local-first", "transactional-outbox"],
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
