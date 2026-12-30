import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  hashSyncTokenSecret,
  issueSyncToken,
  parseSyncToken,
  validateIngestionPayload,
  verifySyncToken,
} from "../src/lib/cloud-sync-token.ts";
import { CloudSyncVault } from "../desktop/cloud-sync-config.ts";
import { verifyCloudSyncToken } from "../desktop/cloud-sink.ts";

const NOW = new Date("2026-12-30T12:00:00.000Z");

test("#644 jeton par école : émission, hash salé, liaison tenant, révocation, expiration", () => {
  const issued = issueSyncToken();
  const parsed = parseSyncToken(issued.token);
  assert.ok(parsed);
  assert.equal(parsed.tokenId, issued.tokenId);
  assert.equal(issued.hash, hashSyncTokenSecret(parsed.secret, issued.salt));
  assert.doesNotMatch(issued.hash, new RegExp(parsed.secret));
  const record = {
    school_id: "school-alpha",
    token_salt: issued.salt,
    token_hash: issued.hash,
    expires_at: "2027-12-30T00:00:00.000Z",
    revoked_at: null,
  };
  assert.equal(verifySyncToken(issued.token, record, "school-alpha", NOW), true);
  // Autre école, révoqué, expiré, secret altéré, format invalide : refusés.
  assert.equal(verifySyncToken(issued.token, record, "school-beta", NOW), false);
  assert.equal(
    verifySyncToken(issued.token, { ...record, revoked_at: NOW.toISOString() }, "school-alpha", NOW),
    false
  );
  assert.equal(
    verifySyncToken(issued.token, { ...record, expires_at: "2026-01-01T00:00:00.000Z" }, "school-alpha", NOW),
    false
  );
  const tampered = `${issued.token.slice(0, -1)}${issued.token.endsWith("A") ? "B" : "A"}`;
  assert.equal(verifySyncToken(tampered, record, "school-alpha", NOW), false);
  assert.equal(parseSyncToken("service-role-key"), null);
  assert.equal(verifySyncToken(null, record, "school-alpha", NOW), false);
});

test("#644 payload d'ingestion borné et typé, doublons refusés", () => {
  const event = {
    eventId: "123e4567-e89b-42d3-a456-426614174000",
    type: "payment.recorded",
    payload: { amount: 1000 },
    createdAt: "2026-12-30T08:00:00.000Z",
  };
  const ok = validateIngestionPayload(
    {
      schoolId: "school-alpha",
      events: [event],
      projection: [
        {
          studentId: "ETU-1",
          name: "Élève Synthétique",
          className: "L1",
          feesDue: 1000,
          feesPaid: 500,
          balanceDue: 500,
          grades: [{ subject: "Algèbre", score: 14 }],
        },
      ],
    },
    NOW
  );
  assert.equal(ok.ok, true);
  for (const body of [
    { schoolId: "school-alpha", events: [event, event] },
    { schoolId: "school-alpha", events: [{ ...event, eventId: "pas-un-uuid" }] },
    { schoolId: "school-alpha", events: Array(101).fill(event) },
    { schoolId: "../etc", events: [] },
    {
      schoolId: "school-alpha",
      projection: [{ studentId: "E", name: "N", className: "L1", feesDue: "x", feesPaid: 0, balanceDue: 0 }],
    },
    {
      schoolId: "school-alpha",
      events: [{ ...event, payload: { blob: "x".repeat(70_000) } }],
    },
  ]) {
    assert.equal(validateIngestionPayload(body, NOW).ok, false);
  }
  // Lot vide = test de liaison sans donnée métier.
  assert.equal(validateIngestionPayload({ schoolId: "school-alpha", events: [], projection: [] }, NOW).ok, true);
});

test("#644 coffre local : 0600, statut sans secret, endpoint TLS exigé", async () => {
  const directory = mkdtempSync(join(tmpdir(), "univia-sync-vault-"));
  try {
    const issued = issueSyncToken();
    const vault = new CloudSyncVault(directory);
    vault.save({
      endpoint: "https://univiaschool.vercel.app/api/cloud-sync/ingest",
      schoolToken: issued.token,
    });
    assert.equal(statSync(vault.filePath).mode & 0o777, 0o600);
    const status = vault.status();
    assert.equal(status.configured, true);
    assert.doesNotMatch(JSON.stringify(status), new RegExp(issued.token.split(".")[1]));
    const reloaded = new CloudSyncVault(directory);
    assert.equal(reloaded.load()?.schoolToken, issued.token);
    assert.throws(
      () => vault.save({ endpoint: "http://example.test/ingest", schoolToken: issued.token }),
      /cloud_sync_endpoint_invalid/
    );
    assert.throws(
      () =>
        vault.save({
          endpoint: "https://univiaschool.vercel.app/api/cloud-sync/ingest",
          schoolToken: "pas-un-jeton",
        }),
      /cloud_sync_token_invalid/
    );
    // Vérification de liaison : lot vide, aucun envoi métier.
    let seenBody: Record<string, unknown> = {};
    const verified = await verifyCloudSyncToken({
      endpoint: "https://univiaschool.vercel.app/api/cloud-sync/ingest",
      schoolToken: issued.token,
      schoolId: "school-alpha",
      fetcher: async (_input, init) => {
        seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({ acceptedEventIds: [] }), { status: 200 });
      },
    });
    assert.equal(verified, true);
    assert.deepEqual(seenBody.events, []);
    assert.deepEqual(seenBody.projection, []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("#644 routes : Super Admin émet une fois, ingestion tenant, aucun secret client", () => {
  const platform = readFileSync(
    "src/app/api/platform/schools/[schoolId]/sync-token/route.ts",
    "utf8"
  );
  assert.match(platform, /role_dev_requis/);
  assert.match(platform, /univia_issue_school_sync_token/);
  assert.match(platform, /univia_revoke_school_sync_token/);
  assert.match(platform, /Affichage unique/);
  assert.match(platform, /\.select\("token_id,installation_id,created_at,expires_at,last_used_at,revoked_at"\)/);
  assert.doesNotMatch(platform, /NEXT_PUBLIC/);
  const ingest = readFileSync("src/app/api/cloud-sync/ingest/route.ts", "utf8");
  assert.match(ingest, /verifySyncToken/);
  assert.match(ingest, /univia_ingest_events/);
  assert.match(ingest, /INGESTION_MAX_BODY_BYTES/);
  const server = readFileSync("desktop/local-server.ts", "utf8");
  assert.match(server, /cloud-sync\/configure/);
  assert.match(server, /actor\.role !== "direction"/);
  assert.doesNotMatch(server, /NEXT_PUBLIC_.*(TOKEN|SECRET)|service_role/);
});

test("#644 PostgreSQL éphémère : deux écoles, inter-tenant, rotation, révocation, ACL", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
    `);
    await db.exec(readFileSync("supabase/migrations/20261231000200_cloud_projection.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/20270105000000_school_sync_tokens.sql", "utf8"));
    await db.exec(`
      insert into public.univia_licence_registry (school_id, school_name, expires_at)
      values ('school-alpha', 'Alpha Synthétique', now() + interval '1 year'),
             ('school-beta', 'Beta Synthétique', now() + interval '1 year');
    `);
    const alpha = issueSyncToken();
    const beta = issueSyncToken();
    const issue = async (school: string, issued: ReturnType<typeof issueSyncToken>, rotate: boolean) =>
      db.query(
        `select public.univia_issue_school_sync_token($1,$2,$3,$4,null,null,now()+interval '1 year',$5) as id`,
        [school, issued.tokenId, issued.salt, issued.hash, rotate]
      );
    await issue("school-alpha", alpha, false);
    await issue("school-beta", beta, false);

    const eventId = "123e4567-e89b-42d3-a456-426614174001";
    const ingest = (school: string, events: unknown, projection: unknown = []) =>
      db.query(`select public.univia_ingest_events($1,$2::jsonb,$3::jsonb) as result`, [
        school,
        JSON.stringify(events),
        JSON.stringify(projection),
      ]);
    const first = await ingest("school-alpha", [
      { eventId, type: "payment.recorded", payload: { amount: 1 }, createdAt: new Date().toISOString() },
    ]);
    assert.deepEqual((first.rows[0] as { result: { accepted: string[] } }).result.accepted, [eventId]);
    // Idempotence : rejeu du même lot, aucun doublon.
    await ingest("school-alpha", [
      { eventId, type: "payment.recorded", payload: { amount: 1 }, createdAt: new Date().toISOString() },
    ]);
    const count = await db.query(`select count(*)::int as c from public.univia_cloud_events`);
    assert.equal((count.rows[0] as { c: number }).c, 1);
    // Inter-tenant : beta ne peut ni réutiliser ni se faire accuser l'événement d'alpha.
    await assert.rejects(
      ingest("school-beta", [
        { eventId, type: "payment.recorded", payload: { amount: 2 }, createdAt: new Date().toISOString() },
      ]),
      /event_school_mismatch/
    );
    // Projection bornée à son école.
    await ingest("school-beta", [], [
      { studentId: "ETU-B", name: "Beta", className: "L1", feesDue: 10, feesPaid: 0, balanceDue: 10, grades: [] },
    ]);
    const projection = await db.query(
      `select school_id from public.univia_projection_students`
    );
    assert.deepEqual(projection.rows, [{ school_id: "school-beta" }]);

    // Rotation alpha : ancien révoqué atomiquement, nouveau actif.
    const alpha2 = issueSyncToken();
    await issue("school-alpha", alpha2, true);
    const tokens = await db.query(
      `select token_id, revoked_at is not null as revoked from public.univia_school_sync_tokens
        where school_id='school-alpha' order by created_at`
    );
    assert.deepEqual(tokens.rows, [
      { token_id: alpha.tokenId, revoked: true },
      { token_id: alpha2.tokenId, revoked: false },
    ]);
    // Révocation explicite + audit.
    const revoked = await db.query(
      `select public.univia_revoke_school_sync_token('school-alpha',$1,null) as ok`,
      [alpha2.tokenId]
    );
    assert.equal((revoked.rows[0] as { ok: boolean }).ok, true);
    const audit = await db.query(
      `select action from public.univia_sync_token_audit order by created_at, action`
    );
    assert.ok((audit.rows as Array<{ action: string }>).some((row) => row.action === "rotated"));
    assert.ok((audit.rows as Array<{ action: string }>).some((row) => row.action === "revoked"));

    // ACL : anon/authenticated ne peuvent ni lire les hash ni appeler les RPC.
    const privileges = await db.query(`
      select
        has_table_privilege('anon', 'public.univia_school_sync_tokens', 'select') as anon_select,
        has_table_privilege('authenticated', 'public.univia_school_sync_tokens', 'select') as auth_select,
        has_function_privilege('anon', 'public.univia_ingest_events(text,jsonb,jsonb)', 'execute') as anon_rpc,
        has_function_privilege('authenticated', 'public.univia_issue_school_sync_token(text,text,text,text,text,uuid,timestamptz,boolean)', 'execute') as auth_issue,
        has_function_privilege('service_role', 'public.univia_ingest_events(text,jsonb,jsonb)', 'execute') as service_rpc
    `);
    assert.deepEqual(privileges.rows[0], {
      anon_select: false,
      auth_select: false,
      anon_rpc: false,
      auth_issue: false,
      service_rpc: true,
    });
    // Licence révoquée : émission et ingestion refusées.
    await db.exec(`update public.univia_licence_registry set revoked=true where school_id='school-beta'`);
    await assert.rejects(issue("school-beta", issueSyncToken(), false), /licence_not_active/);
    await assert.rejects(ingest("school-beta", []), /licence_not_active/);
  } finally {
    await db.close();
  }
});
