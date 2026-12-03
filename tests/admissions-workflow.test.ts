import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  APPLICATION_STATUSES,
  allowedTransitions,
  buildEnrollmentNumber,
  canTransitionApplication,
  firstRelation,
  isApplicationStatus,
  isDecisionStatus,
  missingRequiredDocuments,
  normalizeRequiredDocuments,
  notificationForStatus,
  splitFullName,
} from "../src/lib/admissions.ts";
import { roleCanAccess } from "../src/lib/school-permissions.ts";
import { canAssignSchoolMemberRole } from "../src/lib/school-membership-policy.ts";

const read = (path: string) => readFileSync(path, "utf8");
const migration = read("supabase/migrations/20261211000000_admissions_workflow.sql");

test("application statuses include the full lifecycle with a terminal converted state", () => {
  for (const status of ["draft", "submitted", "under_review", "additional_docs_requested", "accepted", "rejected", "withdrawn", "cancelled", "converted"]) {
    assert.equal(isApplicationStatus(status), true);
  }
  assert.equal(isApplicationStatus("archived"), false);
  assert.equal(isDecisionStatus("accepted"), true);
  assert.equal(isDecisionStatus("rejected"), true);
  assert.equal(isDecisionStatus("converted"), false);
});

test("a candidate can submit and withdraw but can never decide or convert", () => {
  assert.equal(canTransitionApplication("candidate", "draft", "submitted"), true);
  assert.equal(canTransitionApplication("candidate", "additional_docs_requested", "submitted"), true);
  assert.equal(canTransitionApplication("candidate", "submitted", "withdrawn"), true);

  for (const target of ["accepted", "rejected", "converted"] as const) {
    for (const from of APPLICATION_STATUSES) {
      assert.equal(canTransitionApplication("candidate", from, target), false, `${from} -> ${target}`);
    }
  }
});

test("admissions officers instruct files but cannot make the official decision", () => {
  assert.equal(canTransitionApplication("admissions", "submitted", "under_review"), true);
  assert.equal(canTransitionApplication("admissions", "under_review", "additional_docs_requested"), true);
  assert.equal(canTransitionApplication("admissions", "submitted", "withdrawn"), true);

  for (const from of ["under_review", "additional_docs_requested"] as const) {
    assert.equal(canTransitionApplication("admissions", from, "accepted"), false);
    assert.equal(canTransitionApplication("admissions", from, "rejected"), false);
  }
  assert.equal(canTransitionApplication("admissions", "accepted", "converted"), false);
});

test("only the institutional authority records an official decision", () => {
  assert.equal(canTransitionApplication("director", "under_review", "accepted"), true);
  assert.equal(canTransitionApplication("director", "under_review", "rejected"), true);
  assert.equal(canTransitionApplication("director", "submitted", "accepted"), false, "decision requires instruction");
  assert.equal(canTransitionApplication("director", "draft", "accepted"), false);
  for (const role of ["admin", "admissions", "registrar"] as const) {
    assert.equal(canTransitionApplication(role, "under_review", "accepted"), false);
    assert.equal(canTransitionApplication(role, "under_review", "rejected"), false);
  }
  assert.equal(canTransitionApplication("registrar", "under_review", "accepted"), false);
  assert.equal(canTransitionApplication("accountant", "under_review", "accepted"), false);
  assert.equal(canTransitionApplication("teacher", "under_review", "accepted"), false);
});

test("only academic staff can perform the controlled admission-to-student conversion", () => {
  for (const role of ["director", "admin", "registrar"] as const) {
    assert.equal(canTransitionApplication(role, "accepted", "converted"), true);
  }
  assert.equal(canTransitionApplication("admissions", "accepted", "converted"), false);
  assert.equal(canTransitionApplication("teacher", "accepted", "converted"), false);
  assert.equal(canTransitionApplication("candidate", "accepted", "converted"), false);
});

test("allowedTransitions matches the capability matrix instead of a hard-coded UI table", () => {
  assert.deepEqual(allowedTransitions("candidate", "draft"), ["submitted", "withdrawn"]);
  assert.deepEqual(allowedTransitions("admissions", "under_review"), ["additional_docs_requested"]);
  assert.deepEqual(allowedTransitions("admissions", "additional_docs_requested"), ["under_review", "withdrawn"]);
  assert.deepEqual(allowedTransitions("director", "under_review"), ["additional_docs_requested", "accepted", "rejected"]);
  assert.deepEqual(allowedTransitions("registrar", "accepted"), ["converted"]);
});

test("role capabilities keep admissions, scolarity and decision authority separate", () => {
  assert.equal(roleCanAccess("admissions", "admissions_read"), true);
  assert.equal(roleCanAccess("admissions", "admissions_write"), true);
  assert.equal(roleCanAccess("admissions", "admissions_decide"), false);
  assert.equal(roleCanAccess("admissions", "academic_write"), false);

  assert.equal(roleCanAccess("registrar", "admissions_read"), false);
  assert.equal(roleCanAccess("registrar", "admissions_write"), false);
  assert.equal(roleCanAccess("registrar", "admissions_decide"), false);
  assert.equal(roleCanAccess("registrar", "academic_write"), true);

  assert.equal(roleCanAccess("director", "admissions_decide"), true);
  assert.equal(roleCanAccess("admin", "admissions_decide"), false);
  assert.equal(roleCanAccess("director", "admissions_write"), true);
  assert.equal(roleCanAccess("admin", "admissions_write"), true);
  assert.equal(roleCanAccess("accountant", "admissions_read"), false);
  assert.equal(roleCanAccess("teacher", "admissions_read"), false);
});

test("the admissions role is assigned explicitly, never automatically", () => {
  assert.equal(canAssignSchoolMemberRole("director", "admissions"), true);
  assert.equal(canAssignSchoolMemberRole("admin", "admissions"), true);
  assert.equal(canAssignSchoolMemberRole("admissions", "admissions"), false);
  assert.equal(canAssignSchoolMemberRole("registrar", "admissions"), false);
  assert.equal(canAssignSchoolMemberRole("teacher", "admissions"), false);
});

test("required documents accept both string and object configurations", () => {
  const documents = normalizeRequiredDocuments([
    "birth_certificate",
    { code: "diploma", label: "Diplôme" },
    { type: "identity", required: false },
    { code: "photo" },
    "birth_certificate",
    { code: 42 },
    null,
  ]);
  assert.deepEqual(documents, [
    { code: "birth_certificate", label: "birth certificate" },
    { code: "diploma", label: "Diplôme" },
    { code: "photo", label: "photo" },
  ]);
  assert.deepEqual(normalizeRequiredDocuments({}), []);
});

test("an uploaded document is not enough before a decision: verification is required", () => {
  const documents = [
    { document_type: "birth_certificate", verification_status: "pending" },
    { document_type: "diploma", verification_status: "verified" },
    { document_type: "photo" },
  ];
  assert.deepEqual(
    missingRequiredDocuments(["birth_certificate", "diploma", "photo"], documents).map((item) => item.code),
    [],
  );
  assert.deepEqual(
    missingRequiredDocuments(["birth_certificate", "diploma", "photo"], documents, { verifiedOnly: true }).map((item) => item.code),
    ["birth_certificate", "photo"],
  );
  assert.deepEqual(
    missingRequiredDocuments(["birth_certificate", "diploma"], documents, { verifiedOnly: true }).map((item) => item.code),
    ["birth_certificate"],
  );
  assert.deepEqual(
    missingRequiredDocuments(["diploma"], documents, { verifiedOnly: true }),
    [],
  );
});

test("legacy verified booleans remain readable", () => {
  assert.deepEqual(
    missingRequiredDocuments(["diploma"], [{ document_type: "diploma", verified: true }], { verifiedOnly: true }),
    [],
  );
  assert.deepEqual(
    missingRequiredDocuments(["diploma"], [{ document_type: "diploma", verified: false }], { verifiedOnly: true }).map((item) => item.code),
    ["diploma"],
  );
});

test("student name splitting and enrollment numbers are deterministic and sanitised", () => {
  assert.deepEqual(splitFullName("Mamadou Alpha Diallo"), { nom: "Diallo", prenom: "Mamadou Alpha" });
  assert.deepEqual(splitFullName("  Fatoumata  "), { nom: "Fatoumata", prenom: null });
  assert.deepEqual(splitFullName(""), { nom: "", prenom: null });

  assert.equal(buildEnrollmentNumber("CAND-2026/0042", "2026-2027"), "ADM-2026-2027-CAND-20260042");
  assert.equal(buildEnrollmentNumber("...", "???"), "ADM-ANNEE-CAND");
});

test("status notifications are mapped without sensitive academic content", () => {
  assert.equal(notificationForStatus("submitted")?.type, "application_submitted");
  assert.equal(notificationForStatus("under_review")?.type, "application_under_review");
  assert.equal(notificationForStatus("additional_docs_requested")?.type, "additional_docs_requested");
  assert.equal(notificationForStatus("accepted")?.type, "application_accepted");
  assert.equal(notificationForStatus("rejected")?.type, "application_rejected");
  assert.equal(notificationForStatus("converted")?.type, "converted_to_student");
  assert.equal(notificationForStatus("draft"), null);
  assert.equal(notificationForStatus("withdrawn"), null);

  const accepted = notificationForStatus("accepted");
  assert.ok(accepted);
  assert.doesNotMatch(accepted.message, /matricule|moyenne|note|santé/i);
});

test("PostgREST relation normalisation accepts object, array and null shapes", () => {
  assert.deepEqual(firstRelation({ id: "a" }), { id: "a" });
  assert.deepEqual(firstRelation([{ id: "a" }, { id: "b" }]), { id: "a" });
  assert.equal(firstRelation([]), null);
  assert.equal(firstRelation(null), null);
  assert.equal(firstRelation(undefined), null);
});

test("the database migration enforces the same state machine as defence in depth", () => {
  assert.match(migration, /applications_status_check[\s\S]*'converted'/);
  assert.match(migration, /invalid application transition/);
  assert.match(migration, /only the director may decide an application/);
  assert.match(migration, /scolarity permission required/);
  assert.match(migration, /application identity fields are immutable/);
  assert.match(migration, /candidates cannot change institutional fields/);
  assert.match(migration, /candidates cannot verify their own documents/);
});

test("status changes produce one immutable, tenant-scoped audit event", () => {
  assert.match(migration, /application_events are immutable/);
  assert.match(migration, /before update or delete on public\.application_events/);
  assert.match(migration, /alter column school_id set not null/);
  assert.match(migration, /if tg_op = 'UPDATE' and old\.status is distinct from new\.status then/);
  assert.match(migration, /correlation_id/);
  assert.match(migration, /document_ids uuid\[\]/);
  assert.match(migration, /actor_role in \('candidate', 'admin', 'registrar', 'director', 'admissions', 'dev', 'system'\)/);
});

test("candidate notifications stay idempotent and are emitted after the business transaction", () => {
  assert.match(migration, /candidate_notifications_dedupe_uidx/);
  assert.match(migration, /on conflict \(dedupe_key\) do nothing/);
  assert.match(migration, /'application:' \|\| new\.id::text \|\| ':status:' \|\| new\.status/);
  assert.match(migration, /after insert or update or delete on public\.applications/);
});

test("admissions RLS is capability-based and tenant-scoped", () => {
  assert.match(migration, /create or replace function private\.has_school_capability/);
  assert.match(migration, /'admissions_read', 'admissions_write', 'admissions_decide'/);
  const readPolicy = migration.slice(
    migration.indexOf('create policy "admissions staff read applications"'),
    migration.indexOf('create policy "admissions staff update applications"'),
  );
  assert.match(readPolicy, /has_school_capability\('admissions_read'\)/);
  assert.match(readPolicy, /current_school_id\(\)/);
  const updatePolicy = migration.slice(
    migration.indexOf('create policy "admissions staff update applications"'),
    migration.indexOf('drop policy if exists "candidates manage own application documents"'),
  );
  assert.match(updatePolicy, /has_school_capability\('admissions_write'\)/);
});

test("the conversion RPC is locked, transactional and idempotent", () => {
  assert.match(migration, /convert_application_to_student/);
  assert.match(migration, /for update;/);
  assert.match(migration, /converted_student_id is not null/);
  assert.match(migration, /idempotent', true/);
  assert.match(migration, /only an accepted application can be converted/);
  assert.match(migration, /official decision required before conversion/);
  assert.match(migration, /required document not verified/);
  assert.match(migration, /class outside school/);
  assert.match(migration, /curriculum does not match application program\/year/);
  assert.match(migration, /insert into public\.students/);
  assert.match(migration, /insert into public\.administrative_enrollments/);
  assert.match(migration, /applications_converted_student_uidx/);
});

test("admission documents use a private bucket, MIME allow-list and expiring URLs", () => {
  assert.match(migration, /'admission-documents', 'admission-documents', false, 10485760/);
  assert.match(migration, /application\/pdf/);
  assert.match(migration, /application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document/);
  const staffDownload = read("src/app/api/schools/[slug]/admissions/documents/[id]/download/route.ts");
  const candidateDownload = read("src/app/api/admissions/candidates/me/documents/[id]/download/route.ts");
  for (const source of [staffDownload, candidateDownload]) {
    assert.match(source, /createSignedUrl\(document\.storage_path, 60/);
    assert.match(source, /candidate_id|applications\.school_id/);
    assert.doesNotMatch(source, /publicUrl/);
  }
});

test("staff workflow routes call the audited RPCs and never accept a school from the client", () => {
  const detail = read("src/app/api/schools/[slug]/admissions/applications/[id]/route.ts");
  assert.match(detail, /transition_application/);
  assert.match(detail, /crypto\.randomUUID\(\)/);
  assert.match(detail, /\.eq\("school_id", guard\.access\.school\.id\)/);
  assert.doesNotMatch(detail, /status:\s*body\.(accepted|rejected)/);

  const conversion = read("src/app/api/schools/[slug]/admissions/applications/[id]/convert/route.ts");
  assert.match(conversion, /roleCanAccess\(access\.role, "academic_write"\)/);
  assert.match(conversion, /convert_application_to_student/);
  assert.match(conversion, /\.eq\("school_id", access\.school\.id\)/);

  const verify = read("src/app/api/schools/[slug]/admissions/documents/[id]/route.ts");
  assert.match(verify, /verify_application_document/);
  assert.match(verify, /applications\.school_id/);
});

test("candidate withdrawal preserves the audit trail instead of deleting the application", () => {
  const source = read("src/app/api/admissions/candidates/me/applications/[id]/route.ts");
  assert.match(source, /canTransitionApplication\("candidate", application\.status, "withdrawn"\)/);
  assert.match(source, /status: "withdrawn"/);
  assert.doesNotMatch(source, /\.delete\(\)/);
  assert.match(source, /eq\("candidate_id", user\.id\)/);
});

test("candidate application responses never expose internal admissions notes", () => {
  const source = read("src/app/api/admissions/candidates/me/applications/[id]/route.ts");
  const getHandler = source.slice(0, source.indexOf("export async function PATCH"));
  assert.doesNotMatch(getHandler, /admin_notes/);
});

test("candidate routes never trust a candidate id from the request body", () => {
  const sources = [
    read("src/app/api/admissions/candidates/me/applications/route.ts"),
    read("src/app/api/admissions/candidates/me/applications/[id]/route.ts"),
    read("src/app/api/admissions/candidates/me/documents/route.ts"),
    read("src/app/api/admissions/candidates/me/documents/[id]/route.ts"),
  ];
  for (const source of sources) {
    assert.doesNotMatch(source, /candidate_id:\s*body\./);
    assert.doesNotMatch(source, /createServerSupabase\(user\.id\)/);
  }
});

test("email confirmation and password recovery never return tokens in JSON", () => {
  const confirm = read("src/app/api/admissions/candidates/auth/confirm/route.ts");
  const password = read("src/app/api/admissions/candidates/auth/password/route.ts");
  assert.match(confirm, /verifyOtp/);
  assert.match(confirm, /setCandidateSessionCookies/);
  assert.doesNotMatch(confirm, /NextResponse\.json\([^)]*access_token/);
  assert.doesNotMatch(confirm, /NextResponse\.json\([^)]*refresh_token/);
  assert.match(password, /verifyOtp\(\{ token_hash: tokenHash, type: "recovery" \}\)/);
  assert.doesNotMatch(password, /access_token:/);
  assert.doesNotMatch(password, /refresh_token:/);
});
