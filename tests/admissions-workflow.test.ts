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
  isConversionTransition,
  isDecisionReason,
  isDecisionStatus,
  isDecisionTransition,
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
  // A conversion is Scolarité work, never an admissions action.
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
  assert.deepEqual(allowedTransitions("admissions", "additional_docs_requested"), ["withdrawn"]);
  assert.deepEqual(allowedTransitions("director", "under_review"), ["additional_docs_requested", "accepted", "rejected"]);
  assert.deepEqual(allowedTransitions("registrar", "accepted"), ["converted"]);
});

test("the domain state machine stays the single source of truth for the database guard", () => {
  assert.equal(isDecisionTransition("under_review", "accepted"), true);
  assert.equal(isDecisionTransition("submitted", "accepted"), false);
  assert.equal(isConversionTransition("accepted", "converted"), true);
  assert.equal(isConversionTransition("draft", "converted"), false);
  // A conversion is Scolarité work, never an admissions action.
  assert.equal(canTransitionApplication("admissions", "accepted", "converted"), false);

  // A decision always needs a candidate-facing motive, never an internal note.
  assert.equal(isDecisionReason("Dossier complet, pièces vérifiées."), true);
  assert.equal(isDecisionReason("ok"), false);
  assert.equal(isDecisionReason("   "), false);
  assert.equal(isDecisionReason("x".repeat(1001)), false);
  assert.equal(isDecisionReason(null), false);

  // The trigger refuses to move a file back into review once additional
  // documents were requested: the candidate re-submits instead.
  assert.equal(canTransitionApplication("admissions", "additional_docs_requested", "under_review"), false);
  assert.equal(canTransitionApplication("admissions", "additional_docs_requested", "withdrawn"), true);
});

test("role capabilities keep admissions, scolarity and decision authority separate", () => {
  assert.equal(roleCanAccess("admissions", "admissions_read"), true);
  assert.equal(roleCanAccess("admissions", "admissions_write"), true);
  assert.equal(roleCanAccess("admissions", "academic_write"), false);

  assert.equal(roleCanAccess("registrar", "admissions_read"), false);
  assert.equal(roleCanAccess("registrar", "admissions_write"), false);
  assert.equal(roleCanAccess("registrar", "academic_write"), true);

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
  assert.match(staffDownload, /requireModuleAccessFromSchoolAccess\(access,\s*"admissions"\)/);
  assert.ok(
    staffDownload.indexOf("requireModuleAccessFromSchoolAccess") < staffDownload.indexOf(".from("),
    "the Admissions entitlement must be checked before reading the document",
  );
});

test("staff workflow routes call the audited RPCs and never accept a school from the client", () => {
  const detail = read("src/app/api/schools/[slug]/admissions/applications/[id]/route.ts");
  assert.match(detail, /transition_application/);
  assert.match(detail, /currentStatus !== status\s*&&\s*!canTransitionApplication/);
  assert.match(detail, /rejeu_decision_incompatible.*status: 409/);
  assert.match(detail, /crypto\.randomUUID\(\)/);
  assert.match(detail, /\.eq\("school_id", guard\.access\.school\.id\)/);
  assert.doesNotMatch(detail, /status:\s*body\.(accepted|rejected)/);
  // The transition RPC must run with the caller's own JWT: a service-role call
  // has no auth.uid() and the RPC rejects it outright.
  assert.match(detail, /guard\.access\.supabase\.rpc\(\s*"transition_application"/);
  assert.doesNotMatch(detail, /createSupabaseAdmin/);
  assert.doesNotMatch(detail, /p_reason:\s*adminNotes/);
  // A decision is never implicit and never reuses the internal staff note.
  assert.match(detail, /motif_decision_requis/);
  assert.match(detail, /decision_reason/);

  const detailGet = detail.slice(
    detail.indexOf("export async function GET"),
    detail.indexOf("export async function PATCH"),
  );
  const detailPatch = detail.slice(detail.indexOf("export async function PATCH"));
  for (const handler of [detailGet, detailPatch]) {
    assert.match(handler, /requireModuleAccessFromSchoolAccess\(guard\.access,\s*"admissions"\)/);
    assert.match(handler, /entitlementCheck\.status/);
    assert.ok(
      handler.indexOf("requireModuleAccessFromSchoolAccess") < handler.indexOf(".from("),
      "the Admissions entitlement must be checked before accessing application data",
    );
  }

  const conversion = read("src/app/api/schools/[slug]/admissions/applications/[id]/convert/route.ts");
  assert.match(conversion, /roleCanAccess\(access\.role, "academic_write"\)/);
  assert.match(conversion, /convert_application_to_student/);
  assert.match(conversion, /\.eq\("school_id", access\.school\.id\)/);

  const verify = read("src/app/api/schools/[slug]/admissions/documents/[id]/route.ts");
  assert.match(verify, /verify_application_document/);
  assert.match(verify, /applications\.school_id/);
});

test("staff transition RPC supports safe same-outcome retries without changing decisions", () => {
  const replayMigration = read(
    "supabase/migrations/20270106000000_admissions_transition_replay_idempotency.sql",
  );
  assert.match(replayMigration, /create or replace function public\.transition_application/);
  assert.match(replayMigration, /for update;/);
  assert.match(replayMigration, /v_application\.status = p_target_status/);
  assert.match(replayMigration, /decision replay does not match existing outcome/);
  assert.match(replayMigration, /'idempotent', true/);
  assert.match(replayMigration, /v_application\.decision_reason is distinct from v_reason/);
  assert.doesNotMatch(replayMigration, /private\.is_platform_admin/);

  const ci = read(".github/workflows/ci.yml");
  assert.equal(
    ci.split("20270106000000_admissions_transition_replay_idempotency.sql").length - 1,
    2,
    "the migration must run in both PostgreSQL admissions test jobs",
  );
});

test("instruction retries require the original audited reason", () => {
  const replayMigration = read(
    "supabase/migrations/20270106000100_admissions_transition_replay_reason.sql",
  );
  assert.match(replayMigration, /select e\.reason into v_existing_reason/);
  assert.match(replayMigration, /v_existing_reason is distinct from v_reason/);
  assert.match(replayMigration, /transition replay does not match existing outcome/);

  const fixture = read("supabase/tests/fixtures/admissions_lifecycle_assertions.sql");
  assert.match(fixture, /Motif différent au rejeu/);
  assert.match(fixture, /rejected instruction replay changed the review timestamp/);
  assert.match(fixture, /rejected instruction replay created an audit event/);

  const route = read("src/app/api/schools/[slug]/admissions/applications/[id]/route.ts");
  assert.match(route, /transition replay does not match existing outcome/);
  assert.match(route, /rejeu_transition_incompatible.*status: 409/);
  const workspace = read("src/components/schools/AdmissionsWorkspace.tsx");
  assert.match(workspace, /rejeu_transition_incompatible:/);

  const ci = read(".github/workflows/ci.yml");
  assert.equal(
    ci.split("20270106000100_admissions_transition_replay_reason.sql").length - 1,
    2,
    "the reason replay migration must run in both PostgreSQL admissions test jobs",
  );
});

test("the admissions workspace asks for the decision motive before accepting or refusing", () => {
  const workspace = read("src/components/schools/AdmissionsWorkspace.tsx");
  assert.match(workspace, /isDecisionStatus\(status\)\s*&&\s*decisionReason\.trim\(\)\.length\s*<\s*DECISION_REASON_MIN_LENGTH/);
  assert.match(workspace, /decision_reason/);
  assert.match(workspace, /disabled=\{busy \|\| \(isDecisionStatus\(status\) && decisionReasonMissing\)\}/);
});

test("the admissions workspace can submit a required non-decision workflow reason", () => {
  const workspace = read("src/components/schools/AdmissionsWorkspace.tsx");
  assert.match(workspace, /transition_reason:\s*transitionReason\.trim\(\)/);
  assert.match(workspace, /Motif de transition \(si exigé par le workflow actif\)/);
  assert.match(workspace, /motif_transition_requis:/);
});

test("candidate submission is a server-owned transition, not a client timestamp", () => {
  const source = read("src/app/api/admissions/candidates/me/applications/[id]/route.ts");
  assert.match(source, /rpc\(\s*"submit_candidate_application"/);
  // The application_status transition trigger rejects any candidate write to an
  // institutional field, including submitted_at.
  assert.doesNotMatch(source, /submitted_at:\s*new Date\(\)\.toISOString\(\)/);
  assert.match(source, /seul_brouillon_soumittable/);

  const migration = read("supabase/migrations/20261218000000_fix_admissions_workflow_coherence.sql");
  assert.match(migration, /create or replace function public\.submit_candidate_application/);
  assert.match(migration, /submitted_at = now\(\)/);
  assert.match(migration, /candidates cannot change institutional fields/);

  // The candidate-facing detail exposes the official motive, never the notes.
  const getHandler = source.slice(0, source.indexOf("export async function PATCH"));
  assert.match(getHandler, /decision_reason/);
  assert.doesNotMatch(getHandler, /admin_notes/);
});

test("an official decision stays reserved to the director everywhere", () => {
  const workflow = read("supabase/migrations/20261211000000_admissions_workflow.sql");
  assert.match(workflow, /only the director may decide an application/);
  const coherence = read("supabase/migrations/20261218000000_fix_admissions_workflow_coherence.sql");
  assert.match(coherence, /only the institutional authority may decide/);
  assert.match(coherence, /v_role <> 'director'/);
  assert.doesNotMatch(coherence, /v_role not in \('director', 'admin'\)/);
});

test("the coherence migration is applied and asserted by CI", () => {
  const ci = read(".github/workflows/ci.yml");
  assert.match(ci, /20261218000000_fix_admissions_workflow_coherence\.sql/);
  assert.match(ci, /admissions_workflow_coherence_assertions\.sql/);
  assert.ok(ci.includes("postgres-migrations"), "the migration job must exist");
});

test("the native PostgreSQL lifecycle activates and verifies the bound workflow version", () => {
  const ci = read(".github/workflows/ci.yml");
  assert.match(ci, /admissions_workflow_binding_schema\.sql/);
  assert.match(ci, /20270107000000_admission_workflow_versions\.sql/);
  assert.match(ci, /20270108000000_admission_workflow_application_binding\.sql/);
  assert.match(ci, /20270109000000_admission_workflow_publish_idempotency\.sql/);
  const setup = read("supabase/tests/fixtures/admissions_lifecycle_setup.sql");
  assert.match(setup, /activate_admission_workflow/);
  const assertions = read("supabase/tests/fixtures/admissions_lifecycle_assertions.sql");
  assert.match(assertions, /application did not retain the active published workflow version/);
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

// ---------------------------------------------------------------------------
// Candidate lifecycle corrections (20261220000000)
// ---------------------------------------------------------------------------

test("the submission instant is imposed by the server, never by the client", () => {
  const fix = read("supabase/migrations/20261220000000_fix_admissions_submission_and_scolarite_read.sql");
  // The submission instant is institutional metadata: a candidate (or any caller
  // able to write the row) must not be able to backdate it.
  assert.ok(fix.includes("if new.status = 'submitted' and old.status in ('draft', 'additional_docs_requested') then"), "the allowed submission transition must stamp it");
  assert.ok(fix.includes("new.submitted_at := now();"), "the server must impose its own timestamp");
  assert.ok(fix.includes("raise exception 'the submission instant is imposed by the server'"), "any other write must be refused");

  // The candidate route no longer writes the status itself: it calls the
  // server-side RPC, which is what makes the imposed timestamp authoritative.
  const candidate = read("src/app/api/admissions/candidates/me/applications/[id]/route.ts");
  assert.doesNotMatch(candidate, /submitted_at:\s*new Date\(\)/);
  assert.match(candidate, /submit_candidate_application/);
});

test("the stale staff guard no longer blocks the scolarite conversion", () => {
  // The state machine introduced by 20261211000000 is authoritative; the older
  // guard kept the pre-conversion role list and state map and rejected every
  // conversion (registrar -> permission_admissions_requise, director ->
  // transition_admissions_invalide).
  const fix = read("supabase/migrations/20261220000000_fix_admissions_submission_and_scolarite_read.sql");
  assert.match(fix, /create or replace function private\.enforce_admission_application_staff_update/);
  assert.ok(fix.includes("candidature content is candidate-owned"), "candidate-owned fields stay protected");
  assert.ok(fix.includes("and new.status = 'converted'"), "the conversion state is recognised");
  assert.ok(fix.includes("and actor_role not in ('director', 'admin', 'registrar')"), "Scolarite may convert");
  // Neither obsolete refusal may survive in executable code.
  const code = fix.split('comment on')[0];
  assert.ok(!code.includes("transition_admissions_invalide"), "the obsolete transition map is gone");
  assert.ok(!/raise exception.*permission_admissions_requise/.test(code), "the obsolete role list is gone");
});

test("scolarite can read the accepted application it takes over (#319)", () => {
  const fix = read("supabase/migrations/20261220000000_fix_admissions_submission_and_scolarite_read.sql");
  assert.match(fix, /create policy "scolarite read accepted applications"/);
  assert.match(fix, /status in \('accepted', 'converted'\)/);
  assert.match(fix, /has_school_capability\('academic_read'\)/);

  // The read is granted without any write, so a registrar still cannot modify.
  const policies = fix.slice(fix.indexOf('create policy "scolarite read accepted applications"'));
  assert.doesNotMatch(policies, /for update|for insert|for delete|for all/);
});

test("the staff transition RPC runs with the caller session, never the service key", () => {
  // transition_application derives the actor from auth.uid() and the tenant from
  // the membership joined on it; a service-key connection has no `sub` claim, so
  // every staff transition failed with 'authentication required' (HTTP 500).
  // transition_application derives the actor from auth.uid() and the tenant from
  // the membership joined on it; a service-key connection has no `sub` claim, so
  // every staff transition failed with 'authentication required' (HTTP 500).
  const detail = read("src/app/api/schools/[slug]/admissions/applications/[id]/route.ts");
  assert.doesNotMatch(detail, /createSupabaseAdmin/);
  assert.match(detail, /transition_application/);
});

test("the internal note is never silently dropped by a status transition", () => {
  const detail = read("src/app/api/schools/[slug]/admissions/applications/[id]/route.ts");
  assert.match(detail, /admin_notes/);
  assert.match(detail, /update\(\{ admin_notes/);
});

test("the full lifecycle is replayed by a PostgreSQL 17 CI job", () => {
  const ci = read(".github/workflows/ci.yml");
  assert.match(ci, /postgres-admissions-lifecycle:/);
  assert.match(ci, /admissions_lifecycle_assertions\.sql/);
  assert.match(ci, /20261220000000_fix_admissions_submission_and_scolarite_read\.sql/);
});
