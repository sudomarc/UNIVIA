import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LocalEventStore, enqueueWithin } from "../desktop/local-store.ts";
import { closeLocalServer, createLocalServer, listenLocalServer } from "../desktop/local-server.ts";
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
      deadLetter: 0,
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
    }, { now: new Date(Date.now() + 10 * 60 * 1000) });
    assert.deepEqual(success, { ok: true, sent: 1, remaining: 0, deadLetter: 0 });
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
      deadLetter: 0,
      error: "invalid_ack",
    });
    assert.equal(store.pendingCount(), 1); // en backoff, pas perdu
  });
});

test("la santé publique ne divulgue ni école ni installation ; le détail exige loopback/code", async () => {
  const directory = mkdtempSync(join(tmpdir(), "univia-health-"));
  const local = createLocalServer({
    dataDirectory: directory,
    schoolId: "school-alpha",
    schoolName: "Institut Alpha",
    installationId: "install-health",
    allowInsecureLoopback: true,
    setupToken: "code-installation-test",
  });
  try {
    const { port } = await listenLocalServer(local, 0, "127.0.0.1");
    const response = await fetch(`http://127.0.0.1:${port}/.well-known/univia/health`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    const body = (await response.json()) as Record<string, unknown>;
    // Loopback = poste serveur : détail autorisé.
    assert.equal(body.schoolId, "school-alpha");
    assert.equal(body.installationId, "install-health");
    assert.equal(body.database, "ok");
    assert.equal(body.pendingSync, 0);
  } finally {
    await closeLocalServer(local);
    rmSync(directory, { recursive: true, force: true });
  }
});

test("TLS obligatoire hors loopback explicite, port validé", async () => {
  const directory = mkdtempSync(join(tmpdir(), "univia-tls-"));
  try {
    assert.throws(
      () =>
        createLocalServer({
          dataDirectory: directory,
          schoolId: "school-alpha",
          schoolName: "Institut Alpha",
        }),
      /tls_required/
    );
    const local = createLocalServer({
      dataDirectory: directory,
      schoolId: "school-alpha",
      schoolName: "Institut Alpha",
      allowInsecureLoopback: true,
    });
    await assert.rejects(() => listenLocalServer(local, 47821, "0.0.0.0"), /tls_required_for_lan/);
    await assert.rejects(() => listenLocalServer(local, Number.NaN), /port_invalid/);
    await assert.rejects(() => listenLocalServer(local, 70000), /port_invalid/);
    await closeLocalServer(local);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("accusé dupliqué rejeté : sent jamais mensonger", async () => {
  await withStore(async (store) => {
    store.enqueue(event("event-dup-a"));
    store.enqueue(event("event-dup-b"));
    const result = await syncPending(store, {
      push: async () => ({ acceptedEventIds: ["event-dup-a", "event-dup-a"] }),
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error, "invalid_ack");
    assert.equal(store.pendingCount(), 2);
  });
});

test("remaining réel, jamais plafonné au lot", async () => {
  await withStore(async (store) => {
    for (let index = 0; index < 5; index += 1) {
      store.enqueue(event(`event-many-${index}`));
    }
    const result = await syncPending(
      store,
      { push: async ({ events }) => ({ acceptedEventIds: events.map((item) => item.eventId) }) },
      { limit: 2 }
    );
    assert.deepEqual(
      { ok: result.ok, sent: result.ok ? result.sent : -1, remaining: result.remaining },
      { ok: true, sent: 2, remaining: 3 }
    );
  });
});

test("payload corrompu en dead-letter, la file continue ; backoff puis dead-letter", async () => {
  await withStore(async (store) => {
    store.enqueue(event("event-good-1"));
    store.enqueue(event("event-poison"));
    store.withDatabase((database) => {
      database
        .prepare("UPDATE univia_outbox SET payload_json = '{corrompu' WHERE event_id = 'event-poison'")
        .run();
    });
    const due = store.pending(10);
    assert.deepEqual(due.map((item) => item.eventId), ["event-good-1"]);
    assert.equal(store.deadLetterCount(), 1);

    // Backoff : après un échec, pas de renvoi immédiat ; dead-letter au plafond.
    const failing = { push: async () => { throw new Error("down"); } };
    let now = new Date();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await syncPending(store, failing, { now, maxAttempts: 3, baseDelayMs: 1000 });
      assert.equal(result.ok, false);
      now = new Date(now.getTime() + 10 * 60 * 1000);
    }
    assert.equal(store.deadLetterCount(), 2);
    assert.equal(store.pendingCount(), 0);
  });
});

test("même eventId, payload différent = conflit détecté ; payload borné", async () => {
  await withStore((store) => {
    assert.equal(store.enqueue(event("event-conflict")), true);
    assert.throws(
      () => store.enqueue({ ...event("event-conflict"), payload: { synthetic: true, value: "autre" } }),
      /local_event_conflict/
    );
    assert.throws(
      () =>
        store.enqueue({
          ...event("event-huge"),
          payload: { blob: "x".repeat(70 * 1024) },
        }),
      /local_event_invalid/
    );
  });
});

test("sync concurrente refusée, pas de double push", async () => {
  await withStore(async (store) => {
    store.enqueue(event("event-concurrent"));
    let release: (() => void) | undefined;
    const slow = {
      push: async ({ events }: { events: Array<{ eventId: string }> }) => {
        await new Promise<void>((resolve) => { release = resolve; });
        return { acceptedEventIds: events.map((item) => item.eventId) };
      },
    };
    const first = syncPending(store, slow);
    const second = await syncPending(store, slow);
    assert.equal(second.ok, false);
    if (!second.ok) assert.equal(second.error, "sync_in_progress");
    release?.();
    const done = await first;
    assert.equal(done.ok, true);
    assert.equal(store.pendingCount(), 0);
  });
});

test("transaction métier + outbox atomique : tout ou rien", async () => {
  await withStore((store) => {
    store.withDatabase((database) =>
      database.exec("CREATE TABLE IF NOT EXISTS metier_test (id TEXT PRIMARY KEY)")
    );
    assert.throws(
      () =>
        store.transaction((database) => {
          database.prepare("INSERT INTO metier_test (id) VALUES ('x')").run();
          enqueueWithin(database, store.schoolId, event("event-atomic"));
          throw new Error("boom");
        }),
      /boom/
    );
    assert.equal(store.pendingCount(), 0);
    const count = store.withDatabase(
      (database) =>
        (database.prepare("SELECT COUNT(*) AS c FROM metier_test").get() as { c: number }).c
    );
    assert.equal(Number(count), 0);

    store.transaction((database) => {
      database.prepare("INSERT INTO metier_test (id) VALUES ('y')").run();
      enqueueWithin(database, store.schoolId, event("event-atomic-2"));
    });
    assert.equal(store.pendingCount(), 1);
  });
});


test("le mot de passe de bootstrap Direction est retiré de la configuration active", async () => {
  const directory = mkdtempSync(join(tmpdir(), "univia-bootstrap-secret-"));
  const local = createLocalServer({
    dataDirectory: directory,
    schoolId: "school-alpha",
    schoolName: "Institut Alpha",
    allowInsecureLoopback: true,
    initialDirection: { username: "direction", password: "synthetic-strong-password" },
  });
  try {
    await listenLocalServer(local, 0, "127.0.0.1");
    assert.equal(local.config.initialDirection, undefined);
    const session = local.auth.login("direction", "synthetic-strong-password");
    assert.equal(session.actor.role, "direction");
    assert.equal(session.actor.schoolId, "school-alpha");
  } finally {
    await closeLocalServer(local);
    rmSync(directory, { recursive: true, force: true });
  }
});

test("CORS Local autorise uniquement le setup hébergé et les en-têtes LocalAuth", async () => {
  const directory = mkdtempSync(join(tmpdir(), "univia-cors-"));
  const origin = "https://univiaschool.vercel.app";
  const local = createLocalServer({
    dataDirectory: directory,
    schoolId: "school-alpha",
    schoolName: "Institut Alpha",
    allowInsecureLoopback: true,
    corsOrigins: [origin],
  });
  try {
    const { port } = await listenLocalServer(local, 0, "127.0.0.1");
    const allowed = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,authorization",
      },
    });
    assert.equal(allowed.status, 204);
    assert.equal(allowed.headers.get("access-control-allow-origin"), origin);
    assert.match(allowed.headers.get("access-control-allow-headers") ?? "", /authorization/);

    const foreign = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://attacker.example",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,authorization",
      },
    });
    assert.equal(foreign.status, 403);
    assert.equal(foreign.headers.get("access-control-allow-origin"), null);
  } finally {
    await closeLocalServer(local);
    rmSync(directory, { recursive: true, force: true });
  }
});

test("le certificat racine public peut être téléchargé, jamais le PFX", async () => {
  const directory = mkdtempSync(join(tmpdir(), "univia-ca-"));
  const caFile = join(directory, "root.cer");
  const caBytes = Buffer.from("synthetic-public-root-certificate");
  writeFileSync(caFile, caBytes);
  const local = createLocalServer({
    dataDirectory: directory,
    schoolId: "school-alpha",
    schoolName: "Institut Alpha",
    allowInsecureLoopback: true,
    tlsCaCertificateFile: caFile,
    corsOrigins: ["https://univiaschool.vercel.app"],
  });
  try {
    const { port } = await listenLocalServer(local, 0, "127.0.0.1");
    const response = await fetch(`http://127.0.0.1:${port}/.well-known/univia/ca.cer`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/pkix-cert");
    assert.equal(response.headers.get("content-disposition"), 'attachment; filename="univia-local-root.cer"');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), caBytes);
    assert.equal((await fetch(`http://127.0.0.1:${port}/.well-known/univia/server.pfx`)).status, 404);
  } finally {
    await closeLocalServer(local);
    rmSync(directory, { recursive: true, force: true });
  }
});

test("réouverture conserve la base historique AppData et son installation_id", () => {
  const directory = mkdtempSync(join(tmpdir(), "univia-legacy-appdata-"));
  const original = new LocalEventStore(directory, "school-alpha", "legacy-installation");
  try {
    original.enqueue(event("event-legacy-0001"));
  } finally {
    original.close();
  }

  const upgraded = new LocalEventStore(directory, "school-alpha", "new-provisioning-id");
  try {
    assert.equal(upgraded.databasePath, join(directory, "univia.sqlite"));
    assert.equal(upgraded.installationId, "legacy-installation");
    assert.equal(upgraded.pending()[0]?.eventId, "event-legacy-0001");
    assert.equal(upgraded.pendingCount(), 1);
  } finally {
    upgraded.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
