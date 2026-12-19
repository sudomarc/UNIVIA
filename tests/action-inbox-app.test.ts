import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inboxForRole, myRequests } from "../src/lib/action-requests.ts";

test("app connectée : la boîte d'actions est branchée sur Aujourd'hui et Admissions", () => {
  const dashboard = readFileSync("src/app/[slug]/dashboard/page.tsx", "utf8");
  assert.ok(dashboard.includes('import ActionInbox from "@/components/schools/ActionInbox"'));
  // Direction et autres rôles personnels, acteur = rôle de session.
  assert.ok(dashboard.includes('<ActionInbox slug={slug} actorRole={role} />'));
  assert.ok(dashboard.includes('role === "director" ? <ActionInbox'));
  assert.ok(dashboard.includes('role !== "director" ? <ActionInbox'));
  // L'agent de pointage a son libellé et son écran Aujourd'hui.
  assert.ok(dashboard.includes('attendance_agent: "Agent de pointage"'));

  const admissions = readFileSync("src/app/[slug]/admissions/page.tsx", "utf8");
  assert.ok(admissions.includes("<ActionInbox slug={slug} actorRole={access.role} />"));

  // Même composant que la démo : parité démo = app conservée.
  const demo = readFileSync("src/components/demo/DemoApp.tsx", "utf8");
  assert.ok(demo.includes('import ActionInbox from "@/components/schools/ActionInbox"'));

  // Le composant passe par l'API tenant réelle du moteur de demandes.
  const inbox = readFileSync("src/components/schools/ActionInbox.tsx", "utf8");
  assert.ok(inbox.includes("/action-requests"));
  assert.ok(inbox.includes("ActionMenu"));
  assert.ok(inbox.includes("EmptyState"));
});

test("boîte d'actions : séparation stricte des rôles traitants", () => {
  const rows = [
    { id: "1", handler_role: "director", requester_user_id: "u1", status: "pending" },
    { id: "2", handler_role: "accountant", requester_user_id: "u2", status: "in_review" },
    { id: "3", handler_role: "registrar", requester_user_id: "u1", status: "approved" },
    { id: "4", handler_role: "admissions", requester_user_id: "u3", status: "pending" },
  ] as never[];
  assert.deepEqual(inboxForRole(rows, "director").map((r: { id: string }) => r.id), ["1"]);
  assert.deepEqual(inboxForRole(rows, "accountant").map((r: { id: string }) => r.id), ["2"]);
  // Une demande déjà décidée sort de la file du traitant.
  assert.deepEqual(inboxForRole(rows, "registrar"), []);
  assert.deepEqual(inboxForRole(rows, "teacher"), []);
  assert.deepEqual(myRequests(rows, "u1").map((r: { id: string }) => r.id), ["1", "3"]);
});
