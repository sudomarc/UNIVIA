import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { backupStore, maybeDailyBackup, restoreBackupFile } from "../desktop/backup.ts";
import { createCloudProjectionSink } from "../desktop/cloud-sink.ts";
import { LocalJournal } from "../desktop/journal.ts";
import { closeLocalServer, createLocalServer, listenLocalServer } from "../desktop/local-server.ts";
import { LocalEventStore } from "../desktop/local-store.ts";
import { DailyScheduler, nextDailyRun } from "../desktop/scheduler.ts";
import { syncAllPending } from "../desktop/sync-worker.ts";

function tempDir() {
  return mkdtempSync(join(tmpdir(), "univia-local-app-"));
}

async function withServer<T>(
  callback: (base: string, local: ReturnType<typeof createLocalServer>, directory: string) => Promise<T>,
  extra: Record<string, unknown> = {}
): Promise<T> {
  const directory = tempDir();
  const local = createLocalServer({
    dataDirectory: directory,
    schoolId: "school-alpha",
    schoolName: "Institut Alpha",
    allowInsecureLoopback: true,
    setupToken: "code-installation-test",
    initialDirection: { username: "direction", password: "mot-de-passe-direction" },
    corsOrigins: ["https://univiaschool.vercel.app"],
    ...extra,
  });
  try {
    const { port } = await listenLocalServer(local, 0, "127.0.0.1");
    return await callback(`http://127.0.0.1:${port}`, local, directory);
  } finally {
    await closeLocalServer(local);
    rmSync(directory, { recursive: true, force: true });
  }
}

async function login(base: string, username: string, password: string) {
  const response = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(response.status, 200, username);
  const body = (await response.json()) as { token: string };
  return body.token;
}

function authed(token: string) {
  return { "content-type": "application/json", authorization: `Bearer ${token}` };
}

test("parcours métier complet 6 rôles via HTTP, files inter-rôles, outbox", async () => {
  await withServer(async (base, local) => {
    const direction = await login(base, "direction", "mot-de-passe-direction");
    // Direction crée les comptes des autres rôles ; aucun compte par défaut.
    for (const role of ["scolarite", "comptabilite", "enseignant", "agent", "admissions"]) {
      const created = await fetch(`${base}/api/local/users`, {
        method: "POST",
        headers: authed(direction),
        body: JSON.stringify({ username: role, password: `mot-de-passe-${role}`, role }),
      });
      assert.equal(created.status, 201, role);
    }
    const tokens: Record<string, string> = { direction };
    for (const role of ["scolarite", "comptabilite", "enseignant", "agent", "admissions"]) {
      tokens[role] = await login(base, role, `mot-de-passe-${role}`);
    }

    // /api/auth/context : direction = director, lié à l'école de la licence.
    const context = await fetch(`${base}/api/auth/context`, { headers: authed(direction) });
    const contextBody = (await context.json()) as Record<string, unknown>;
    assert.equal(contextBody.role, "director");
    assert.equal(contextBody.schoolId, "school-alpha");

    // Admissions -> Direction décide -> Scolarité valide -> Comptabilité encaisse.
    const application = await fetch(`${base}/api/local/applications`, {
      method: "POST",
      headers: authed(tokens.admissions),
      body: JSON.stringify({ name: "Aïcha Diallo (fictive)", className: "Licence 1 Informatique" }),
    });
    assert.equal(application.status, 201);
    const { applicationId } = (await application.json()) as { applicationId: string };

    // Scolarité ne peut pas valider avant la décision Direction.
    const tooEarly = await fetch(`${base}/api/local/applications/validate`, {
      method: "POST",
      headers: authed(tokens.scolarite),
      body: JSON.stringify({ applicationId }),
    });
    assert.equal(tooEarly.status, 409);

    const decided = await fetch(`${base}/api/local/applications/decide`, {
      method: "POST",
      headers: authed(direction),
      body: JSON.stringify({ applicationId, approve: true }),
    });
    assert.equal(decided.status, 200);
    const validated = await fetch(`${base}/api/local/applications/validate`, {
      method: "POST",
      headers: authed(tokens.scolarite),
      body: JSON.stringify({ applicationId, feesDue: 4500000 }),
    });
    assert.equal(validated.status, 200);
    const { studentId } = (await validated.json()) as { studentId: string };

    // Enseignant ne peut pas encaisser ; Comptabilité oui.
    const forbidden = await fetch(`${base}/api/local/payments`, {
      method: "POST",
      headers: authed(tokens.enseignant),
      body: JSON.stringify({ studentId, amount: 1000 }),
    });
    assert.equal(forbidden.status, 403);
    const payment = await fetch(`${base}/api/local/payments`, {
      method: "POST",
      headers: authed(tokens.comptabilite),
      body: JSON.stringify({ studentId, amount: 1500000, method: "Espèces" }),
    });
    assert.equal(payment.status, 201);
    assert.equal(((await payment.json()) as { balanceDue: number }).balanceDue, 3000000);

    // Agent pointe (QR), double scan dédupliqué.
    const attendance = await fetch(`${base}/api/local/attendance`, {
      method: "POST",
      headers: authed(tokens.agent),
      body: JSON.stringify({ qrPayload: `UNIVIA:${studentId}`, present: true }),
    });
    assert.equal(attendance.status, 200);
    const again = await fetch(`${base}/api/local/attendance`, {
      method: "POST",
      headers: authed(tokens.agent),
      body: JSON.stringify({ qrPayload: `UNIVIA:${studentId}`, present: true }),
    });
    assert.equal(((await again.json()) as { deduplicated: boolean }).deduplicated, true);

    // Enseignant saisit, note invisible en projection avant publication.
    const grade = await fetch(`${base}/api/local/grades`, {
      method: "POST",
      headers: authed(tokens.enseignant),
      body: JSON.stringify({ studentId, subject: "Algèbre", score: 14.5 }),
    });
    assert.equal(grade.status, 201);
    assert.deepEqual(local.app.publicProjection()[0]?.grades, []);
    const published = await fetch(`${base}/api/local/grades/publish`, {
      method: "POST",
      headers: authed(tokens.scolarite),
      body: "{}",
    });
    assert.equal(((await published.json()) as { published: number }).published, 1);
    assert.equal(local.app.publicProjection()[0]?.grades.length, 1);

    // File Direction : encaissement visible. Outbox : événements en attente.
    const work = await fetch(`${base}/api/local/work`, { headers: authed(direction) });
    const workBody = (await work.json()) as { work: Array<{ kind: string }> };
    assert.ok(workBody.work.some((item) => item.kind === "encaissement"));
    assert.ok(local.store.pendingCount() >= 6);

    // Non authentifié refusé, CORS allowlist seulement.
    assert.equal((await fetch(`${base}/api/local/students`)).status, 401);
    const corsOk = await fetch(`${base}/api/auth/context`, {
      method: "OPTIONS",
      headers: { origin: "https://univiaschool.vercel.app" },
    });
    assert.equal(corsOk.status, 204);
    assert.equal(
      corsOk.headers.get("access-control-allow-origin"),
      "https://univiaschool.vercel.app"
    );
    const corsDenied = await fetch(`${base}/api/auth/context`, {
      method: "OPTIONS",
      headers: { origin: "https://evil.example" },
    });
    assert.equal(corsDenied.status, 403);
    assert.equal(corsDenied.headers.get("access-control-allow-origin"), null);
  });
});

test("auth locale : verrouillage, mot de passe court refusé, session expirée refusée", async () => {
  await withServer(async (base, local) => {
    assert.throws(
      () => local.auth.createUser({ username: "court", password: "1234", role: "agent" }),
      /password_too_short/
    );
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: "direction", password: "mauvais-mot-de-passe" }),
      });
      assert.ok([401, 423].includes(response.status));
    }
    const locked = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "direction", password: "mot-de-passe-direction" }),
    });
    assert.equal(locked.status, 423);
    assert.equal(local.auth.actorForToken("jeton-inconnu"), null);
  });
});

test("licence lecture seule : écritures refusées, lecture et sync permises", async () => {
  await withServer(
    async (base) => {
      const direction = await login(base, "direction", "mot-de-passe-direction");
      const write = await fetch(`${base}/api/local/students`, {
        method: "POST",
        headers: authed(direction),
        body: JSON.stringify({ name: "Test Fictif", className: "L1" }),
      });
      assert.equal(write.status, 403);
      assert.equal(((await write.json()) as { error: string }).error, "license_read_only");
      const read = await fetch(`${base}/api/local/students`, { headers: authed(direction) });
      assert.equal(read.status, 200);
    },
    { licenseState: "read_only" }
  );
});

test("sauvegarde vérifiée, quotidienne, restauration avec copie de sécurité", async () => {
  const directory = tempDir();
  const backupDirectory = join(directory, "sauvegardes");
  try {
    const store = new LocalEventStore(directory, "school-alpha", "install-backup");
    store.enqueue({
      eventId: "event-backup-1",
      schoolId: "school-alpha",
      type: "student.updated",
      payload: { synthetic: true },
      createdAt: "2026-12-24T08:00:00.000Z",
    });
    const backup = backupStore(store, backupDirectory);
    assert.equal(backup.integrity, "ok");
    assert.equal(backup.pending, 1);
    const daily = maybeDailyBackup(store, backupDirectory);
    assert.equal(daily.skipped, true);
    store.enqueue({
      eventId: "event-backup-2",
      schoolId: "school-alpha",
      type: "student.updated",
      payload: { synthetic: true },
      createdAt: "2026-12-24T09:00:00.000Z",
    });
    assert.equal(store.pendingCount(), 2);
    store.close();

    const restored = restoreBackupFile({
      dataDirectory: directory,
      backupFile: backup.file,
      expectedSchoolId: "school-alpha",
    });
    assert.ok(restored.safetyCopy);
    assert.equal(restored.pending, 1);
    assert.throws(
      () =>
        restoreBackupFile({
          dataDirectory: directory,
          backupFile: backup.file,
          expectedSchoolId: "school-beta",
        }),
      /backup_school_mismatch/
    );
    const reopened = new LocalEventStore(directory, "school-alpha");
    assert.equal(reopened.pendingCount(), 1);
    reopened.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("journal : secrets masqués, rotation bornée", () => {
  const directory = tempDir();
  try {
    const journal = new LocalJournal(directory, { maxBytes: 200, keepFiles: 2 });
    journal.info("login", { username: "direction", password: "ne-doit-pas-apparaitre" });
    for (let index = 0; index < 20; index += 1) journal.info("tick", { index });
    const content = readFileSync(journal.filePath, "utf8");
    assert.doesNotMatch(content, /ne-doit-pas-apparaitre/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("connecteur cloud : HTTPS exigé, jeton école, projection, accusé validé", async () => {
  assert.throws(
    () =>
      createCloudProjectionSink({
        endpoint: "http://cloud.example/sync",
        schoolToken: "univia_sync_0123456789abcdef.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      }),
    /cloud_endpoint_tls_required/
  );
  const directory = tempDir();
  try {
    const store = new LocalEventStore(directory, "school-alpha", "install-cloud");
    store.enqueue({
      eventId: "event-cloud-1",
      schoolId: "school-alpha",
      type: "payment.recorded",
      payload: { amount: 1000 },
      createdAt: "2026-12-24T08:00:00.000Z",
    });
    let seenAuth = "";
    let seenBody: Record<string, unknown> = {};
    const sink = createCloudProjectionSink({
      endpoint: "https://cloud.example/sync",
      schoolToken: "univia_sync_0123456789abcdef.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      projection: () => [{ studentId: "ETU-1" }],
      fetcher: async (_input, init) => {
        seenAuth = String((init?.headers as Record<string, string>).authorization);
        seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({ acceptedEventIds: ["event-cloud-1"] }), {
          status: 200,
        });
      },
    });
    const result = await syncAllPending(store, sink);
    assert.equal(result.ok, true);
    assert.equal(result.sent, 1);
    assert.equal(seenAuth, "Bearer univia_sync_0123456789abcdef.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    assert.equal(seenBody.schoolId, "school-alpha");
    assert.deepEqual(seenBody.projection, [{ studentId: "ETU-1" }]);
    store.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("planification quotidienne : prochain passage, pas de chevauchement", async () => {
  const morning = new Date("2026-12-24T08:00:00");
  assert.equal(nextDailyRun(morning, 18).getHours(), 18);
  assert.equal(nextDailyRun(morning, 18).getDate(), 24);
  const evening = new Date("2026-12-24T19:00:00");
  assert.equal(nextDailyRun(evening, 18).getDate(), 25);
  let runs = 0;
  const scheduler = new DailyScheduler(async () => {
    runs += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  const [first, second] = await Promise.all([scheduler.runNow(), scheduler.runNow()]);
  assert.deepEqual([first, second].sort(), [false, true]);
  assert.equal(runs, 1);
});
