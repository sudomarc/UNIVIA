import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const helper = read("src/lib/candidate-auth.ts");
const register = read("src/app/api/admissions/candidates/auth/register/route.ts");
const login = read("src/app/api/admissions/candidates/auth/login/route.ts");
const session = read("src/app/api/admissions/candidates/auth/session/route.ts");
const logout = read("src/app/api/admissions/candidates/auth/logout/route.ts");
const password = read("src/app/api/admissions/candidates/auth/password/route.ts");
const applications = read("src/app/api/admissions/candidates/me/applications/route.ts");
const application = read("src/app/api/admissions/candidates/me/applications/[id]/route.ts");
const documents = read("src/app/api/admissions/candidates/me/documents/route.ts");
const document = read("src/app/api/admissions/candidates/me/documents/[id]/route.ts");
const notifications = read("src/app/api/admissions/candidates/me/notifications/route.ts");
const passwordHashMigration = read("supabase/migrations/20261203000002_candidate_password_hash_deprecation.sql");
const candidateFixesMigration = read(
  "supabase/migrations/20261223000000_candidate_auth_catalog_and_documents_fixes.sql"
);
const documentHelper = read("src/lib/admission-document.ts");
const envExample = read(".env.example");

test("candidate sessions validate a JWT and active confirmed profile, then rotate HTTP-only cookies", () => {
  assert.match(helper, /auth\.getUser\(accessToken\)/);
  assert.match(helper, /auth\.refreshSession\(\{ refresh_token: refreshToken \}\)/);
  assert.match(helper, /email_confirmed_at/);
  assert.match(helper, /candidate\?\.is_active/);
  assert.match(helper, /httpOnly: true/);
  assert.match(helper, /setCandidateSessionCookies/);
});

test("candidate registration uses Auth sign-up and never writes password hashes", () => {
  assert.match(register, /auth\.signUp/);
  assert.match(register, /createSupabaseAdmin\(\)/);
  assert.doesNotMatch(register, /auth\.admin\.createUser/);
  assert.doesNotMatch(register, /password_hash/);
  assert.match(passwordHashMigration, /alter column password_hash drop not null/);
  assert.match(envExample, /AUTH_CANDIDATE_EMAIL_CONFIRM_REDIRECT_URL/);
  assert.match(envExample, /AUTH_PASSWORD_RESET_REDIRECT_URL/);
});

test("candidate login and session never return access or refresh tokens in JSON", () => {
  assert.match(login, /setCandidateSessionCookies/);
  assert.doesNotMatch(login, /NextResponse\.json\(\{[^}]*\baccess_token\b/);
  assert.doesNotMatch(login, /NextResponse\.json\(\{[^}]*\brefresh_token\b/);
  assert.doesNotMatch(session, /access_token:/);
  assert.doesNotMatch(session, /refresh_token:/);
  assert.match(session, /candidateJson\(auth/);
});

test("candidate auth responses are marked no-store", () => {
  for (const source of [login, register, logout, password]) {
    assert.match(source, /no-store|markCandidateResponsePrivate/);
  }
  assert.match(session, /candidateJson\(auth/);
  assert.match(helper, /response\.headers\.set\("Cache-Control", "no-store"\)/);
});

test("candidate logout revokes the current Supabase session and clears cookies", () => {
  assert.match(logout, /auth\.admin\.signOut/);
  assert.match(logout, /clearCandidateSessionCookies/);
});

test("candidate password recovery sends through Auth and verifies a recovery token before update", () => {
  assert.match(password, /resetPasswordForEmail/);
  assert.match(password, /verifyOtp\(\{ token_hash: tokenHash, type: "recovery" \}\)/);
  assert.match(password, /auth\.updateUser\(\{ password \}\)/);
  assert.doesNotMatch(password, /status: 501/);
});

test("all candidate owner APIs use the resolved JWT rather than the user UUID", () => {
  for (const source of [applications, application, documents, document, notifications]) {
    assert.match(source, /resolveCandidateSession\(request\)/);
    assert.match(source, /createServerSupabase\(accessToken\)/);
    assert.match(source, /candidateJson\(auth/);
    assert.doesNotMatch(source, /createServerSupabase\(user\.id\)/);
  }
});

test("candidate document uploads enforce private-bucket size and MIME limits", () => {
  assert.match(documents, /MAX_ADMISSION_DOCUMENT_SIZE/);
  assert.match(documents, /ALLOWED_ADMISSION_DOCUMENT_MIME_TYPES\.has\(file\.type\)/);
  assert.match(documents, /isValidAdmissionDocumentContent\(fileBytes, file\.type\)/);
  assert.match(documents, /admissionDocumentExtension\(file\.type\)/);
  assert.match(documents, /crypto\.randomUUID\(\)/);
  assert.match(documents, /\.from\("admission-documents"\)/);
  assert.match(documentHelper, /0x25, 0x50, 0x44, 0x46, 0x2d/);
  assert.doesNotMatch(documents, /file\.name\.split\("\."\)/);
});

test("candidate uploads and deletions are bound to the candidate's own application", () => {
  assert.match(documents, /\.eq\("candidate_id", user\.id\)/);
  assert.match(documents, /EDITABLE_APPLICATION_STATUSES/);
  assert.match(documents, /"additional_docs_requested"/);
  assert.match(document, /\.eq\("applications\.candidate_id", user\.id\)/);
  assert.match(document, /storage_path\.startsWith\(`\$\{user\.id\}\/`\)/);
  assert.match(document, /\.eq\("application_id", document\.application_id\)/);
});

test("candidate document deletion stops on storage failure and attempts compensation on DB failure", () => {
  assert.match(document, /if \(storageError\)/);
  assert.match(document, /return candidateJson\(auth, \{ error: "suppression_fichier_impossible" \}/);
  assert.match(document, /restoreError/);
  assert.match(document, /upsert: true/);
});

test("candidate application listing reports an exact total and aggregates the global cap safely", () => {
  assert.match(applications, /count: "exact"/);
  assert.match(applications, /count_active_program_applications/);
  assert.doesNotMatch(applications, /\.select\("id", \{ count: "exact", head: true \}\)/);
  assert.match(candidateFixesMigration, /create or replace function public\.count_active_program_applications/);
  assert.match(candidateFixesMigration, /security definer/);
});

test("candidate mutations filter by candidate_id so a foreign application cannot be touched", () => {
  assert.match(application, /\.eq\("candidate_id", user\.id\)/);
  assert.match(application, /candidature_non_modifiable/);
  assert.match(notifications, /count: "exact"/);
});

test("the corrective migration hardens the public catalogue, resubmission and notifications", () => {
  assert.match(candidateFixesMigration, /grant usage on schema public to anon/);
  assert.match(candidateFixesMigration, /grant select on public\.admission_programs/);
  assert.match(candidateFixesMigration, /in \('draft', 'additional_docs_requested'\)/);
  assert.match(candidateFixesMigration, /submitted_at = coalesce\(submitted_at, now\(\)\)/);
  assert.match(candidateFixesMigration, /drop policy if exists "system insert candidate notifications"/);
  assert.match(candidateFixesMigration, /revoke all on public\.candidates from authenticated/);
  assert.match(candidateFixesMigration, /bucket_id = 'admission-documents'/);
  assert.match(candidateFixesMigration, /'additional_docs_requested'/);
});
