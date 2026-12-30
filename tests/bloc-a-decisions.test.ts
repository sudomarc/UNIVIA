import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  availableCreditBalance,
  creditBalance,
  creditExpiryDateForAcademicYear,
  creditLots,
  planCreditExpiry,
  STUDENT_CREDIT_EXPIRY_RULE,
  type CreditLedgerEntry,
} from "../src/lib/student-credit.ts";
import {
  DEFAULT_MESSAGE_PREFERENCES,
  MESSAGE_CHANNEL_POLICY,
  resolveMessageDelivery,
  validateMessageEvent,
} from "../src/lib/notification-delivery.ts";
import {
  clampSignedUrlExpirySeconds,
  parsePrivateStudentPhotoPath,
} from "../src/lib/student-photo-url.ts";

/**
 * Bloc A — décisions Patrick du 2026-12-30 : notifications WhatsApp
 * d'abord / SMS secours (#221), prix licence définitif pilote (#208,
 * couvert par public-pricing.test.ts), expiration du crédit étudiant
 * en fin d'année scolaire (#303), privatisation photos préparée sans
 * mutation Production (#162). Données 100 % synthétiques.
 */

const read = (path: string) => readFileSync(path, "utf8");

test("crédit : expiration fin d'année scolaire, lot utilisable le dernier jour inclus", () => {
  assert.equal(STUDENT_CREDIT_EXPIRY_RULE.rule, "fin_annee_scolaire");
  assert.equal(creditExpiryDateForAcademicYear({ end_date: "2027-06-30" }), "2027-06-30");
  assert.equal(creditExpiryDateForAcademicYear({ end_date: "2027-02-30" }), null);
  assert.equal(creditExpiryDateForAcademicYear(null), null);

  const entries: CreditLedgerEntry[] = [
    { id: "lot-2026", entry_type: "credit_created", amount_gnf: 50_000, expires_on: "2027-06-30", created_at: "2026-10-01" },
    { id: "lot-2027", entry_type: "credit_created", amount_gnf: 20_000, expires_on: "2028-06-30", created_at: "2027-10-01" },
    { entry_type: "credit_applied", amount_gnf: 30_000 },
  ];
  // FIFO : l'affectation consomme d'abord le lot qui expire le plus tôt.
  assert.deepEqual(
    creditLots(entries).map((lot) => [lot.entry_id, lot.remaining_gnf]),
    [["lot-2026", 20_000], ["lot-2027", 20_000]]
  );
  assert.equal(availableCreditBalance(entries, "2027-06-30"), 40_000);
  assert.equal(availableCreditBalance(entries, "2027-07-01"), 20_000);
  assert.deepEqual(planCreditExpiry(entries, "2027-07-01"), [
    { lot_entry_id: "lot-2026", amount_gnf: 20_000, expires_on: "2027-06-30" },
  ]);
  // Idempotent : une fois l'écriture passée, plus rien à expirer.
  const settled: CreditLedgerEntry[] = [
    ...entries,
    { entry_type: "credit_expired", amount_gnf: 20_000, expires_on: "2027-06-30" },
  ];
  assert.deepEqual(planCreditExpiry(settled, "2027-07-01"), []);
  assert.equal(creditBalance(settled), 20_000);
  assert.equal(availableCreditBalance(settled, "2027-07-01"), 20_000);
});

test("crédit : lot historique sans date d'expiration jamais expiré rétroactivement", () => {
  const entries: CreditLedgerEntry[] = [
    { id: "legacy", entry_type: "credit_created", amount_gnf: 10_000, expires_on: null },
  ];
  assert.equal(availableCreditBalance(entries, "2030-01-01"), 10_000);
  assert.deepEqual(planCreditExpiry(entries, "2030-01-01"), []);
});

test("crédit : migration d'expiration atomique, idempotente, comptabilité seule", () => {
  const migration = read("supabase/migrations/20270104000000_student_credit_school_year_expiry.sql");
  assert.match(migration, /'credit_expired'/);
  assert.match(migration, /add column if not exists expires_on date/);
  assert.match(migration, /private\.current_academic_year/);
  assert.match(migration, /'expire:' \|\| v_lot\.id::text/);
  assert.match(migration, /on conflict \(school_id, idempotency_key\) do nothing/);
  assert.match(migration, /create or replace function public\.expire_student_credit/);
  assert.match(migration, /accountant_required/);
  // L'affectation solde les lots expirés avant de calculer le solde.
  const apply = migration.slice(migration.indexOf("function public.apply_student_credit"));
  assert.ok(
    apply.indexOf("expire_student_credit_lots") < apply.indexOf("student_credit_balance"),
    "expiration avant solde dans apply_student_credit"
  );
  assert.doesNotMatch(migration, /is_platform_admin/);

  const route = read("src/app/api/schools/[slug]/accounting/students/[id]/credit/route.ts");
  assert.match(route, /availableCreditBalance/);
  assert.match(route, /expire_student_credit/);
  assert.match(route, /"student_finance_read"/);
  assert.match(route, /"finance_write"/);
});

test("notifications : politique WhatsApp d'abord, SMS secours, simulation honnête", () => {
  assert.equal(MESSAGE_CHANNEL_POLICY.primary, "whatsapp");
  assert.equal(MESSAGE_CHANNEL_POLICY.fallback, "sms");
  assert.equal(MESSAGE_CHANNEL_POLICY.mode, "simulated");
  assert.equal(MESSAGE_CHANNEL_POLICY.real_send, false);
  assert.deepEqual(DEFAULT_MESSAGE_PREFERENCES, {
    phone: null,
    whatsapp_enabled: true,
    sms_enabled: true,
    opted_out_events: [],
  });

  const validated = validateMessageEvent(
    {
      event_code: "payment.validated",
      dedupe_key: "bloc-a:payment:1",
      payload: { reference: "REC-1", status: "valide" },
      action_path: "/ecole-fictive/dashboard",
    },
    "ecole-fictive"
  );
  assert.equal(validated.ok, true);
  if (!validated.ok) return;
  // Défauts + numéro explicite : WhatsApp seul en file, pas de double envoi.
  const queued = resolveMessageDelivery({
    event: validated.value,
    preferences: { ...DEFAULT_MESSAGE_PREFERENCES, phone: "+224620000000" },
    mode: "simulated",
  });
  assert.deepEqual(queued, {
    ok: true,
    decisions: [{ channel: "whatsapp", status: "queued", reason: null }],
  });
  // Sans numéro explicite : supprimé et journalisé, jamais deviné.
  const suppressed = resolveMessageDelivery({
    event: validated.value,
    preferences: DEFAULT_MESSAGE_PREFERENCES,
    mode: "simulated",
  });
  assert.deepEqual(suppressed, {
    ok: true,
    decisions: [{ channel: null, status: "suppressed", reason: "numero_invalide" }],
  });
  // WhatsApp désactivé par l'utilisateur : SMS prend le relais.
  const sms = resolveMessageDelivery({
    event: validated.value,
    preferences: { phone: "+224620000000", whatsapp_enabled: false, sms_enabled: true },
    mode: "simulated",
  });
  assert.deepEqual(sms, {
    ok: true,
    decisions: [{ channel: "sms", status: "queued", reason: null }],
  });
});

test("notifications : défauts base/API/UI alignés, aucun envoi réel", () => {
  const migration = read("supabase/migrations/20270104000100_notification_whatsapp_first_defaults.sql");
  assert.match(migration, /alter column whatsapp_enabled set default true/);
  assert.match(migration, /alter column sms_enabled set default true/);
  assert.doesNotMatch(migration, /update public\.user_notification_preferences/);

  const route = read("src/app/api/notifications/preferences/route.ts");
  assert.match(route, /whatsapp_enabled: true/);
  assert.match(route, /sms_enabled: true/);

  const settings = read("src/components/schools/SettingsShared.tsx");
  assert.ok(
    settings.indexOf('"whatsapp_enabled"') < settings.indexOf('"sms_enabled"'),
    "WhatsApp avant SMS dans les réglages"
  );
  assert.match(settings, /Canal principal/);
  assert.match(settings, /Secours si WhatsApp échoue/);

  const center = read("src/components/schools/NotificationCenter.tsx");
  assert.match(center, /whatsapp_enabled/);
  assert.ok(center.indexOf("whatsapp_enabled") < center.lastIndexOf("sms_enabled"));
});

test("photos : parsing strict du chemin privé, durée signée bornée", () => {
  assert.deepEqual(
    parsePrivateStudentPhotoPath("student-photos/aaaaaaaa-0000-0000-0000-000000000001/photo.png"),
    {
      schoolId: "aaaaaaaa-0000-0000-0000-000000000001",
      filename: "photo.png",
      objectPath: "aaaaaaaa-0000-0000-0000-000000000001/photo.png",
    }
  );
  for (const bad of [
    "students/photo.png",
    "/students/photo.png",
    "student-photos/ecole/../photo.png",
    "student-photos/ecole/dossier/photo.png",
    "student-photos/ecole/.hidden.png",
    "student-photos//photo.png",
    "https://exemple.test/photo.png",
    null,
    undefined,
  ]) {
    assert.equal(parsePrivateStudentPhotoPath(bad), null, String(bad));
  }
  assert.equal(clampSignedUrlExpirySeconds(10), 60);
  assert.equal(clampSignedUrlExpirySeconds(86_400), 3600);
  assert.equal(clampSignedUrlExpirySeconds("3600"), 3600);
  assert.equal(clampSignedUrlExpirySeconds(undefined), 3600);
});

test("photos : route signée tenant/rôle, migration gated, runbook sauvegarde/rollback", () => {
  const route = read("src/app/api/student-photos/signed-url/route.ts");
  assert.match(route, /parsePrivateStudentPhotoPath/);
  assert.match(route, /createSignedUrl\(parsed\.objectPath, clampSignedUrlExpirySeconds/);
  assert.doesNotMatch(route, /createSignedUrl\(photoPath/);
  assert.match(route, /"director", "admin", "registrar"/);

  const migration = read("supabase/migrations/20270104000200_student_photos_privatisation.sql");
  assert.match(migration, /'student-photos',\s*\n\s*'student-photos',\s*\n\s*false/);
  assert.match(migration, /legacy_students_bucket_not_empty/);
  assert.match(migration, /set public = false/);
  assert.doesNotMatch(migration, /delete from storage\.(objects|buckets)/i);

  const runbook = read("docs/STUDENT_PHOTOS_STORAGE_MIGRATION.md");
  assert.match(runbook, /Décision Patrick du 2026-12-30/);
  assert.match(runbook, /jeton Supabase renouvelé/);
  assert.match(runbook, /Sauvegarde Production vérifiée/);
  assert.match(runbook, /## Rollback/);
  assert.match(runbook, /Rien n'a été appliqué en Production/);
});
