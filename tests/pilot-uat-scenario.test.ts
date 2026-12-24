import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  closeLocalServer,
  createLocalServer,
  listenLocalServer,
  type LocalServer,
} from "../desktop/local-server.ts";
import { syncAllPending, type ProjectionSink } from "../desktop/sync-worker.ts";
import {
  ACTION_REQUEST_CATALOG,
  READ_ONLY_ERROR,
  checkActionRequestInput,
  type ActionRequestType,
} from "../src/lib/action-requests.ts";

/**
 * Bloc G — recette pilote automatisée (données 100 % fictives).
 *
 * Scénario séquentiel exécuté sur le vrai code desktop local-first
 * (HTTP loopback + SQLite éphémère), dans l'ordre d'une journée pilote :
 * école fictive → comptes → classe/cours → étudiants fictifs → payload
 * carte QR → scan simulé code/API → présence (+ doublon) → hors ligne
 * (cloud injoignable, file conservée) → synchronisation (reprise
 * idempotente) → vérification scolarité + direction → cross-établissement
 * refusé → étudiant/parent lecture seule.
 *
 * Limites honnêtes (voir docs/PILOT_UAT_CHECKLIST.md) :
 * - le scan est simulé par l'API locale, pas par un téléphone réel (#420) ;
 * - le desktop local n'a pas encore d'entités classe/cours : la classe est
 *   portée par `className`, le cours par la matière de la note ;
 * - la carte QR physique/imprimée et le cloud réel ne sont pas prouvés ici.
 */

type Json = Record<string, unknown>;

async function call(
  base: string,
  path: string,
  options: { method?: string; token?: string; body?: Json } = {}
): Promise<{ status: number; body: Json }> {
  const response = await fetch(`${base}${path}`, {
    method: options.method ?? "GET",
    headers: {
      "content-type": "application/json",
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  return { status: response.status, body: (await response.json()) as Json };
}

async function login(base: string, username: string, password: string): Promise<string> {
  const { status, body } = await call(base, "/api/auth/login", {
    method: "POST",
    body: { username, password },
  });
  assert.equal(status, 200, `login ${username}`);
  return body.token as string;
}

test("recette pilote Bloc G : scénario fictif complet, étape par étape", async (t) => {
  const dirA = mkdtempSync(join(tmpdir(), "univia-uat-a-"));
  const dirB = mkdtempSync(join(tmpdir(), "univia-uat-b-"));

  // Cloud fictif : d'abord injoignable (hors ligne), puis joignable.
  // Il déduplique par eventId comme le contrat ProjectionSink l'exige.
  let cloudOnline = false;
  const cloudEvents = new Map<string, unknown>();
  const cloudSink: ProjectionSink = {
    push: async ({ schoolId, events }) => {
      if (!cloudOnline) throw new Error("cloud_unavailable_simulated");
      assert.equal(schoolId, "ecole-fictive-pilote");
      for (const event of events) cloudEvents.set(event.eventId, event);
      return { acceptedEventIds: events.map((event) => event.eventId) };
    },
  };

  const schoolA: LocalServer = createLocalServer({
    dataDirectory: dirA,
    schoolId: "ecole-fictive-pilote",
    schoolName: "Institut Fictif Pilote",
    allowInsecureLoopback: true,
    setupToken: "code-installation-uat",
    initialDirection: { username: "direction", password: "mot-de-passe-direction-uat" },
    cloudSink,
  });
  const schoolB: LocalServer = createLocalServer({
    dataDirectory: dirB,
    schoolId: "ecole-fictive-voisine",
    schoolName: "Institut Fictif Voisin",
    allowInsecureLoopback: true,
    setupToken: "code-installation-uat-b",
    initialDirection: { username: "direction", password: "mot-de-passe-direction-uat-b" },
  });

  try {
    const { port: portA } = await listenLocalServer(schoolA, 0, "127.0.0.1");
    const { port: portB } = await listenLocalServer(schoolB, 0, "127.0.0.1");
    const baseA = `http://127.0.0.1:${portA}`;
    const baseB = `http://127.0.0.1:${portB}`;
    const tokens: Record<string, string> = {};
    const students: Array<{ id: string; name: string }> = [];

    await t.test("1. école fictive créée, direction liée à cette école", async () => {
      tokens.direction = await login(baseA, "direction", "mot-de-passe-direction-uat");
      const context = await call(baseA, "/api/auth/context", { token: tokens.direction });
      assert.equal(context.status, 200);
      assert.equal(context.body.schoolId, "ecole-fictive-pilote");
      assert.equal(context.body.role, "director");
      const status = await call(baseA, "/api/local/status", { token: tokens.direction });
      assert.equal(status.body.schoolName, "Institut Fictif Pilote");
    });

    await t.test("2. comptes scolarité, enseignant, agent créés par la direction", async () => {
      for (const role of ["scolarite", "enseignant", "agent"]) {
        const created = await call(baseA, "/api/local/users", {
          method: "POST",
          token: tokens.direction,
          body: { username: role, password: `mot-de-passe-${role}-uat`, role },
        });
        assert.equal(created.status, 201, role);
        tokens[role] = await login(baseA, role, `mot-de-passe-${role}-uat`);
      }
      // Un non-direction ne peut pas créer de compte.
      const refused = await call(baseA, "/api/local/users", {
        method: "POST",
        token: tokens.scolarite,
        body: { username: "pirate", password: "mot-de-passe-pirate", role: "direction" },
      });
      assert.equal(refused.status, 403);
    });

    await t.test("3. classe et cours : étudiants fictifs inscrits en Licence 1 Informatique", async () => {
      // Desktop local : pas d'entité classe/cours (limite documentée) ;
      // classe = className, cours prouvé à l'étape note (matière Algèbre).
      for (const name of ["Aïcha Diallo (fictive)", "Mamadou Bah (fictif)", "Fatou Camara (fictive)"]) {
        const created = await call(baseA, "/api/local/students", {
          method: "POST",
          token: tokens.scolarite,
          body: { name, className: "Licence 1 Informatique", feesDue: 4500000 },
        });
        assert.equal(created.status, 201, name);
        students.push({ id: created.body.studentId as string, name });
      }
      const list = await call(baseA, "/api/local/students", { token: tokens.scolarite });
      const rows = list.body.students as Array<Json>;
      assert.equal(rows.length, 3);
      assert.ok(rows.every((row) => row.className === "Licence 1 Informatique"));
    });

    await t.test("4. carte QR : payload UNIVIA:<id> par étudiant, inconnu refusé", async () => {
      // Le payload encodé dans la carte est dérivé de l'identifiant étudiant ;
      // l'impression physique de la carte n'est pas prouvée ici.
      for (const student of students) assert.match(student.id, /^ETU-[0-9A-F]{8}$/);
      const unknown = await call(baseA, "/api/local/attendance", {
        method: "POST",
        token: tokens.agent,
        body: { qrPayload: "UNIVIA:ETU-INCONNU", present: true },
      });
      assert.equal(unknown.status, 404);
      assert.equal(unknown.body.error, "student_not_found");
    });

    await t.test("5. scan simulé code/API : présence créée, doublon dédupliqué", async () => {
      const scan = await call(baseA, "/api/local/attendance", {
        method: "POST",
        token: tokens.agent,
        body: { qrPayload: `UNIVIA:${students[0].id}`, present: true },
      });
      assert.equal(scan.status, 200);
      assert.equal(scan.body.present, true);
      assert.equal(scan.body.deduplicated, false);
      assert.equal(scan.body.studentName, students[0].name);

      const again = await call(baseA, "/api/local/attendance", {
        method: "POST",
        token: tokens.agent,
        body: { qrPayload: `UNIVIA:${students[0].id}`, present: true },
      });
      assert.equal(again.body.deduplicated, true);

      // Un enseignant ne pointe pas les présences (rôle agent/scolarité).
      const wrongRole = await call(baseA, "/api/local/attendance", {
        method: "POST",
        token: tokens.enseignant,
        body: { qrPayload: `UNIVIA:${students[1].id}`, present: true },
      });
      assert.equal(wrongRole.status, 403);
    });

    await t.test("6. cours : note d'Algèbre saisie, invisible famille avant publication", async () => {
      const grade = await call(baseA, "/api/local/grades", {
        method: "POST",
        token: tokens.enseignant,
        body: { studentId: students[0].id, subject: "Algèbre", score: 14.5 },
      });
      assert.equal(grade.status, 201);
      const projection = schoolA.app.publicProjection();
      assert.deepEqual(projection.find((row) => row.studentId === students[0].id)?.grades, []);
    });

    await t.test("7. hors ligne : cloud injoignable, travail local continue, file conservée", async () => {
      const pendingBefore = schoolA.store.pendingCount();
      assert.ok(pendingBefore >= 5, `événements en attente: ${pendingBefore}`);

      const sync = await call(baseA, "/api/local/sync", {
        method: "POST",
        token: tokens.direction,
        body: {},
      });
      assert.equal(sync.status, 502);
      assert.equal(sync.body.ok, false);
      // Rien n'est perdu ni marqué envoyé à tort.
      assert.equal(schoolA.store.pendingCount(), pendingBefore);
      assert.equal(cloudEvents.size, 0);

      // Le travail local continue hors ligne : deuxième présence pointée.
      const scan = await call(baseA, "/api/local/attendance", {
        method: "POST",
        token: tokens.agent,
        body: { qrPayload: `UNIVIA:${students[1].id}`, present: true },
      });
      assert.equal(scan.status, 200);
      assert.equal(schoolA.store.pendingCount(), pendingBefore + 1);
    });

    await t.test("8. synchronisation : reprise après backoff, tout part, idempotente", async () => {
      cloudOnline = true;
      // Constat recette : les événements en échec sont en backoff (30 s par
      // défaut) ; un clic sync immédiat n'envoie que les événements dus.
      // La reprise complète a lieu au passage suivant, pas instantanément.
      const immediate = await call(baseA, "/api/local/sync", {
        method: "POST",
        token: tokens.direction,
        body: {},
      });
      assert.equal(immediate.status, 200);
      assert.equal(immediate.body.ok, true);
      assert.ok((immediate.body.remaining as number) > 0, "backoff visible, pas masqué");

      // Passage suivant (horloge avancée de 31 s, comme le scheduler le fera) :
      const resumed = await syncAllPending(schoolA.store, cloudSink, {
        now: new Date(Date.now() + 31_000),
      });
      assert.equal(resumed.ok, true);
      assert.equal(resumed.remaining, 0);
      assert.ok(cloudEvents.size >= 6, `événements cloud: ${cloudEvents.size}`);

      const types = [...cloudEvents.values()].map(
        (event) => (event as { type: string }).type
      );
      assert.ok(types.includes("student.enrolled"));
      assert.ok(types.includes("attendance.marked"));
      assert.ok(types.includes("grade.recorded"));

      // Re-sync : rien à renvoyer, aucun doublon côté cloud.
      const total = cloudEvents.size;
      const again = await call(baseA, "/api/local/sync", {
        method: "POST",
        token: tokens.direction,
        body: {},
      });
      assert.equal(again.body.sent, 0);
      assert.equal(cloudEvents.size, total);
    });

    await t.test("9. vérification scolarité + direction : notes publiées, files cohérentes", async () => {
      const published = await call(baseA, "/api/local/grades/publish", {
        method: "POST",
        token: tokens.scolarite,
        body: {},
      });
      assert.equal(published.body.published, 1);
      const projection = schoolA.app.publicProjection();
      const row = projection.find((entry) => entry.studentId === students[0].id);
      assert.equal(row?.grades.length, 1);
      assert.equal(row?.balanceDue, 4500000);

      const directionWork = await call(baseA, "/api/local/work", { token: tokens.direction });
      const kinds = (directionWork.body.work as Array<Json>).map((item) => item.kind);
      assert.ok(kinds.includes("notes"), "direction voit la publication des notes");

      const status = await call(baseA, "/api/local/status", { token: tokens.scolarite });
      assert.equal(status.status, 200);
      assert.equal(status.body.schoolId, "ecole-fictive-pilote");
    });

    await t.test("10. cross-établissement refusé : jeton et QR de A rejetés par B", async () => {
      // Le jeton de session de l'école A n'existe pas dans l'école B.
      const foreignToken = await call(baseB, "/api/local/students", {
        token: tokens.direction,
      });
      assert.equal(foreignToken.status, 401);

      // Même avec un compte valide de B, le QR d'un étudiant de A est inconnu.
      const directionB = await login(baseB, "direction", "mot-de-passe-direction-uat-b");
      const createdB = await call(baseB, "/api/local/users", {
        method: "POST",
        token: directionB,
        body: { username: "agent", password: "mot-de-passe-agent-uat-b", role: "agent" },
      });
      assert.equal(createdB.status, 201);
      const agentB = await login(baseB, "agent", "mot-de-passe-agent-uat-b");
      const foreignQr = await call(baseB, "/api/local/attendance", {
        method: "POST",
        token: agentB,
        body: { qrPayload: `UNIVIA:${students[0].id}`, present: true },
      });
      assert.equal(foreignQr.status, 404);

      const listB = await call(baseB, "/api/local/students", { token: directionB });
      assert.deepEqual(listB.body.students, []);
    });

    await t.test("11. étudiant/parent lecture seule : aucune écriture, consultation OK", () => {
      const allTypes = Object.keys(ACTION_REQUEST_CATALOG) as ActionRequestType[];
      for (const role of ["student", "guardian"] as const) {
        for (const type of allTypes) {
          const result = checkActionRequestInput(
            {
              title: "Demande fictive UAT",
              details: "Détails fictifs de recette.",
              amount_gnf: 100000,
              idempotency_key: "uat-bloc-g-0001",
              type,
            },
            role,
            { dormantEnabled: true }
          );
          assert.equal(result.ok, false, `${role} ${type}`);
          assert.equal(!result.ok && result.error, READ_ONLY_ERROR);
          assert.equal(!result.ok && result.status, 403);
        }
      }
      // Consultation : la projection famille ne contient que du publié.
      const projection = schoolA.app.publicProjection();
      assert.equal(projection.length, 3);
      assert.ok(projection.every((row) => row.className === "Licence 1 Informatique"));
    });
  } finally {
    await closeLocalServer(schoolA);
    await closeLocalServer(schoolB);
    rmSync(dirA, { recursive: true, force: true });
    rmSync(dirB, { recursive: true, force: true });
  }
});
