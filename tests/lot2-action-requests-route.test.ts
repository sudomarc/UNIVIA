import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const route = read("src/app/api/schools/[slug]/action-requests/route.ts");

test("action-requests expose GET/POST/PATCH", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function POST/);
  assert.match(route, /export async function PATCH/);
});

test("action-requests POST est idempotent (23505 -> replayed)", () => {
  assert.match(route, /error\.code === "23505"/);
  assert.match(route, /replayed: true/);
});

test("action-requests PATCH refuse la modification concurrente", () => {
  assert.match(route, /\.eq\("status",\s*current\.status\)/);
  assert.match(route, /decision_non_enregistree/);
});

test("action-requests PATCH notifie le demandeur via outbox", () => {
  assert.match(route, /emitNotificationFromServer/);
  assert.match(route, /actionDecisionEvent/);
});

test("action-requests repli 503 si migration absente", () => {
  assert.match(route, /fonctionnalite_non_deployee/);
});
