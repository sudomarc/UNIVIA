import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(
  new URL("../src/app/api/admin/audit/route.ts", import.meta.url),
  "utf8",
);
const migration = readFileSync(
  new URL("../supabase/migrations/20261202000000_audit_enhancements.sql", import.meta.url),
  "utf8",
);

test("manual audit RPC is called only after platform DEV authorization", () => {
  assert.match(route, /requirePlatformDev/);
  assert.match(route, /p_actor_id:\s*auth\.access\.user\.id/);
  assert.match(route, /p_actor_role:\s*"dev"/);
});

test("audit write RPC accepts only the verified DEV role and is service-role-only", () => {
  assert.match(migration, /p_actor_role is distinct from 'dev'/);
  assert.match(migration, /revoke all on function private\.log_support_action\([\s\S]*?from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function private\.log_support_action\([\s\S]*?to service_role/i);
});
