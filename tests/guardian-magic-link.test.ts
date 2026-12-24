import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildGuardianShareMessage,
  buildGuardianShareUrl,
  computeGuardianLinkExpiry,
  generateGuardianMagicLinkToken,
  guardianLinkPortalEnabled,
  guardianLinkTokenHashMatches,
  hashGuardianMagicLinkToken,
  isGuardianLinkTokenShape,
  maskGuardianPhone,
  redeemGuardianMagicLink,
  sanitizeGuardianShareOrigin,
  type GuardianMagicLinkRecord,
} from "../src/lib/guardian-magic-link.ts";

/**
 * #591 — lien parent WhatsApp/SMS sans compte : lecture seule,
 * expiration, révocation, consentement/association validés par
 * l'établissement, aucun auto-rattachement, un seul enfant par lien.
 */

function activeRecord(overrides: Partial<GuardianMagicLinkRecord> = {}): GuardianMagicLinkRecord {
  const token = generateGuardianMagicLinkToken();
  const now = new Date("2026-12-23T12:00:00.000Z");
  return {
    id: "11111111-1111-4111-8111-111111111111",
    school_id: "school-a",
    student_id: "student-1",
    token_hash: token.tokenHash,
    token_preview: token.tokenPreview,
    status: "active",
    allowed_scopes: ["presence", "results_published"],
    consent_status: "granted",
    validated_by: "director-1",
    expires_at: computeGuardianLinkExpiry(now),
    revoked_at: null,
    ...overrides,
  };
}

test("token : aléatoire, haché SHA-256 uniquement, aperçu non révélateur", () => {
  const first = generateGuardianMagicLinkToken();
  const second = generateGuardianMagicLinkToken();
  assert.notEqual(first.token, second.token);
  assert.equal(first.token.length, 43);
  assert.match(first.token, /^[A-Za-z0-9_-]+$/);
  assert.match(first.tokenHash, /^[0-9a-f]{64}$/);
  assert.notEqual(first.tokenHash, first.token);
  assert.equal(first.tokenPreview.includes(first.token), false);
  assert.equal(first.tokenPreview.length, 10);
  assert.equal(isGuardianLinkTokenShape(first.token), true);
  assert.equal(isGuardianLinkTokenShape(`${first.token}x`), false);
  assert.equal(isGuardianLinkTokenShape(""), false);
  assert.equal(isGuardianLinkTokenShape(null), false);
});

test("hachage : comparaison à temps constant, haché différent refusé", () => {
  const { tokenHash } = generateGuardianMagicLinkToken();
  assert.equal(guardianLinkTokenHashMatches(hashGuardianMagicLinkToken("t"), tokenHash), false);
  assert.equal(guardianLinkTokenHashMatches(tokenHash, tokenHash), true);
  assert.equal(hashGuardianMagicLinkToken("abc"), hashGuardianMagicLinkToken("abc"));
});

test("rédemption fail-closed : chaque condition manquante refuse, motif précis", () => {
  const now = new Date("2026-12-23T12:00:00.000Z");
  const record = activeRecord();
  const input = () => {
    const presented = generateGuardianMagicLinkToken();
    return {
      presentedTokenHash: presented.tokenHash, // pas celui du record
      schoolId: "school-a",
      studentId: "student-1",
      now,
    };
  };
  // Portail désactivé : refus même avec un lien parfait.
  assert.equal(
    redeemGuardianMagicLink(record, { ...input(), presentedTokenHash: record.token_hash }, { portalEnabled: false }).ok,
    false
  );
  assert.equal(redeemGuardianMagicLink(null, { ...input(), presentedTokenHash: record.token_hash }, { portalEnabled: true }).ok, false);
  const ok = redeemGuardianMagicLink(
    record,
    { presentedTokenHash: record.token_hash, schoolId: "school-a", studentId: "student-1", now },
    { portalEnabled: true }
  );
  assert.equal(ok.ok, true);

  const fails = (r: GuardianMagicLinkRecord | null, i: Partial<Parameters<typeof redeemGuardianMagicLink>[1]> = {}, opts = { portalEnabled: true }) => {
    const base = { presentedTokenHash: r?.token_hash ?? "", schoolId: "school-a", studentId: "student-1", now, ...i };
    const result = redeemGuardianMagicLink(r, base as never, opts);
    return result.ok ? "ok" : result.reason;
  };
  assert.equal(fails(activeRecord({ token_hash: hashGuardianMagicLinkToken("other") }), { presentedTokenHash: record.token_hash }), "token_mismatch");
  assert.equal(
    fails(activeRecord({ expires_at: new Date(now.getTime() - 1000).toISOString() })),
    "expired"
  );
  assert.equal(fails(activeRecord({ status: "revoked", revoked_at: now.toISOString() })), "revoked");
  assert.equal(fails(activeRecord({ consent_status: "not_recorded" })), "consent_missing");
  assert.equal(fails(activeRecord({ consent_status: "withdrawn" })), "consent_missing");
  assert.equal(fails(activeRecord({ validated_by: null })), "not_validated");
  assert.equal(fails(activeRecord({ school_id: "school-b" }), { schoolId: "school-a" }), "tenant_mismatch");
  assert.equal(fails(activeRecord({ student_id: "student-2" }), { studentId: "student-1" }), "tenant_mismatch");
  assert.equal(fails(null), "unknown_token");
});

test("activation double désactivée par défaut : ni env seul, ni école seule", () => {
  assert.equal(guardianLinkPortalEnabled({}, false), false);
  assert.equal(guardianLinkPortalEnabled({ UNIVIA_GUARDIAN_LINK_PORTAL_ENABLED: "true" }, false), false);
  assert.equal(guardianLinkPortalEnabled({ UNIVIA_GUARDIAN_LINK_PORTAL_ENABLED: "1" }, true), false);
  assert.equal(
    guardianLinkPortalEnabled({ UNIVIA_GUARDIAN_LINK_PORTAL_ENABLED: "true" }, true),
    true
  );
});

test("expiration bornée : défaut 90 jours, maximum 365, minimum 1", () => {
  const now = new Date("2026-12-23T12:00:00.000Z");
  assert.equal(computeGuardianLinkExpiry(now), new Date(now.getTime() + 90 * 86400_000).toISOString());
  assert.equal(
    computeGuardianLinkExpiry(now, 10_000),
    new Date(now.getTime() + 365 * 86400_000).toISOString()
  );
  assert.equal(
    computeGuardianLinkExpiry(now, 0),
    new Date(now.getTime() + 1 * 86400_000).toISOString()
  );
});

test("partage : URL assainie, message personnel et confidentiel, téléphone masqué", () => {
  assert.equal(sanitizeGuardianShareOrigin("https://univia.example/"), "https://univia.example");
  assert.equal(sanitizeGuardianShareOrigin("http://localhost:3000"), "http://localhost:3000");
  assert.equal(sanitizeGuardianShareOrigin("http://univia.example"), null);
  assert.equal(sanitizeGuardianShareOrigin("javascript:alert(1)"), null);
  assert.equal(sanitizeGuardianShareOrigin(42), null);
  const url = buildGuardianShareUrl("https://univia.example", "tok_tok");
  assert.equal(url, "https://univia.example/parent/lien?t=tok_tok");
  const message = buildGuardianShareMessage({
    schoolName: "Institut Fictif",
    studentName: "Aïcha Diallo",
    shareUrl: url,
    expiresAt: "2027-03-23T12:00:00.000Z",
  });
  assert.match(message, /Institut Fictif/);
  assert.match(message, /Aïcha Diallo/);
  assert.match(message, /parent\/lien\?t=/);
  assert.match(message, /personnel et confidentiel/);
  assert.match(message, /aucune demande ni paiement/);
  assert.equal(maskGuardianPhone("+224 620 11 22 33"), "•••••233");
  assert.equal(maskGuardianPhone("12"), null);
  assert.equal(maskGuardianPhone(null), null);
});

test("migration : haché uniquement, aucun accès anon/authenticated, aucun auto-rattachement", () => {
  const sql = readFileSync(
    "supabase/migrations/20261231000100_guardian_magic_links.sql",
    "utf8"
  );
  assert.match(sql, /token_hash text not null unique\s*\n?\s*check \(token_hash ~ '\^\[0-9a-f\]\{64\}\$'\)/);
  assert.doesNotMatch(sql, /token text(?!_)/, "le token en clair n'a aucune colonne");
  assert.match(sql, /guardian_link_portal_enabled boolean not null default false/);
  assert.match(sql, /guardian_magic_link_tenant_mismatch/);
  assert.match(sql, /revoke all on public\.guardian_magic_links from anon, authenticated/);
  assert.match(sql, /grant all on public\.guardian_magic_links to service_role/);
  assert.doesNotMatch(sql, /grant \w+ on public\.guardian_magic_links to authenticated/);
  assert.doesNotMatch(sql, /for select to authenticated/);
  assert.doesNotMatch(sql, /insert into public\.school_memberships/);
  assert.match(sql, /status <> 'active'\s*\n?\s*or \(consent_status = 'granted'/);
  assert.match(sql, /revoked_at is not null and revocation_reason is not null/);
});

test("route établissement : double activation, consentement requis, token renvoyé une seule fois", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/guardian-links/route.ts",
    "utf8"
  );
  assert.match(route, /resolveSchoolAccess/);
  assert.match(route, /role !== "director" && auth\.access\.role !== "admin"/);
  assert.match(route, /guardianLinkPortalEnabled\(process\.env, schoolRow\.guardian_link_portal_enabled\)/);
  assert.match(route, /module_dormant_desactive/);
  assert.match(route, /consentement_requis/);
  assert.match(route, /eq\("school_id", auth\.access\.school\.id\)/, "l'étudiant est vérifié dans le tenant");
  assert.match(route, /token: token\.token/);
  assert.match(route, /token_hash: token\.tokenHash/);
  assert.match(route, /maskGuardianPhone/);
  assert.match(route, /buildGuardianShareMessage/);
  assert.match(route, /"Cache-Control": "no-store"/);
  // Révocation tracée et limitée au tenant.
  assert.match(route, /revocation_reason: reason/);
  assert.match(route, /\.eq\("id", linkId\)\s*\n\s*\.eq\("school_id", auth\.access\.school\.id\)/);
});

test("route parent : lecture seule stricte, refus générique, token hors URL", () => {
  const route = readFileSync("src/app/api/parent/consultation/route.ts", "utf8");
  assert.match(route, /keyPrefix: "public:guardian-consultation"/);
  assert.match(route, /isGuardianLinkTokenShape/);
  assert.match(route, /hashGuardianMagicLinkToken/);
  assert.match(route, /error: "lien_invalide" \}, \{ status: 403 \}/);
  // Aucune écriture : pas d'insert/update/delete.
  assert.doesNotMatch(route, /\.insert\(|\.update\(|\.delete\(/);
  // Toute méthode autre que POST (lecture) est refusée lecture seule.
  for (const method of ["GET", "PUT", "PATCH", "DELETE"]) {
    assert.match(route, new RegExp(`export async function ${method}\\(\\)`));
  }
  assert.match(route, /READ_ONLY_ERROR/);
  const page = readFileSync("src/app/parent/lien/page.tsx", "utf8");
  assert.match(page, /history\.replaceState/, "le token est retiré de l'URL");
  assert.match(page, /POST/);
  assert.doesNotMatch(page, /fetch\("\/api\/[a-z-]+",\s*\{\s*method: "(PUT|PATCH|DELETE)"/);
  const migration = readFileSync(
    "supabase/migrations/20261227000016_guardian_links.sql",
    "utf8"
  );
  // Le lien magique ne contourne pas le modèle #204 : aucun membership parent.
  assert.doesNotMatch(page + route, /school_memberships/);
  assert.match(migration, /guardian_link_tenant_mismatch/);
});
