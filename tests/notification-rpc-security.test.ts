import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(
  new URL("../supabase/migrations/20261207000000_notifications_event_log.sql", import.meta.url),
  "utf8",
);
const hardening = readFileSync(
  new URL("../supabase/migrations/20261209000000_support_notifications_hardening.sql", import.meta.url),
  "utf8",
);
const helper = readFileSync(
  new URL("../src/lib/notifications.ts", import.meta.url),
  "utf8",
);

test("notification RPCs are not executable by authenticated clients", () => {
  assert.match(migration, /revoke all on function public\.send_notification\([\s\S]*?from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.send_notification\([\s\S]*?to service_role/i);
  assert.match(migration, /revoke all on function public\.log_system_event\([\s\S]*?from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.log_system_event\([\s\S]*?to service_role/i);
  assert.match(hardening, /from public, anon, authenticated/);
  assert.match(hardening, /to service_role/);
});

test("authenticated users cannot insert or rewrite notification content", () => {
  assert.doesNotMatch(migration, /create policy "system insert notifications"/i);
  assert.doesNotMatch(migration, /grant select, insert, update on public\.user_notifications to authenticated/i);
  assert.match(migration, /grant update \(status, read_at\) on public\.user_notifications to authenticated/i);
  assert.match(migration, /with check \(user_id = auth\.uid\(\) and status in \('read', 'archived'\)\)/i);
  assert.doesNotMatch(migration, /grant select, insert on public\.system_event_log to authenticated/i);
});

test("server notification helper validates tenant and uses the privileged client only server-side", () => {
  assert.match(helper, /import "server-only"/);
  assert.match(helper, /createSupabaseAdmin/);
  assert.match(helper, /auth\.getUser\(accessToken\)/);
  assert.match(helper, /SUPPORT_NOTIFICATION_RULES/);
  assert.match(helper, /school_memberships/);
  assert.match(helper, /destinataire_hors_tenant/);
  assert.match(helper, /channels\[0\] !== "in_app"/);
  assert.doesNotMatch(helper, /callerClient\.rpc\("send_notification"/);
  assert.doesNotMatch(helper, /callerClient\.rpc\("log_system_event"/);
});

for (const path of [
  "../src/app/api/schools/[slug]/support/tickets/route.ts",
  "../src/app/api/schools/[slug]/support/tickets/[id]/route.ts",
  "../src/app/api/schools/[slug]/support/incidents/route.ts",
  "../src/app/api/schools/[slug]/support/incidents/[id]/route.ts",
]) {
  test(`support route uses the authorized notification helper: ${path}`, () => {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.match(source, /sendNotification/);
    assert.doesNotMatch(source, /\.rpc\(["']send_notification["']/);
  });
}
