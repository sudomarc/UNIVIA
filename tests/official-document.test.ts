import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import {
  buildOfficialDocumentPdf,
  isGeneratableDocumentType,
  matchesOfficialDocumentContentHash,
  officialDocumentContentHash,
  OFFICIAL_DOCUMENT_TEMPLATE_VERSION,
  publicVerificationView,
  verificationPayload,
} from "../src/lib/official-document.ts";

/**
 * #386 — documents officiels vérifiables. Décisions métier ouvertes non
 * inventées : relevé/PV non générables tant que OPEN-002 n'est pas tranché.
 */

test("only attestation is generatable without further business decision", () => {
  assert.equal(isGeneratableDocumentType("attestation_scolarite"), true);
  assert.equal(isGeneratableDocumentType("releve_notes"), false);
  assert.equal(isGeneratableDocumentType("proces_verbal"), false);
});

test("QR payload carries only the opaque verification token", () => {
  const payload = verificationPayload("https://example.test/api/documents/verify", "tok-abc");
  assert.equal(payload, "https://example.test/api/documents/verify?t=tok-abc");
  assert.doesNotMatch(payload, /note|montant|matricule/i);
});

test("public verification view exposes no document content", () => {
  const view = publicVerificationView({
    status: "revoked",
    schoolName: "Institut Exemple",
    type: "attestation_scolarite",
    reference: "DOC-20261217-ABCD1234",
    issuedAt: "2026-12-17T10:00:00.000Z",
  });
  assert.deepEqual(Object.keys(view).sort(), [
    "document_type",
    "issued_at",
    "reference",
    "school_name",
    "status",
  ]);
  assert.equal(view.status, "revoked");
});

test("official document PDF is deterministic and carries the reference", () => {
  const input = {
    reference: "DOC-20261217-ABCD1234",
    type: "attestation_scolarite" as const,
    snapshot: {
      schoolName: "Institut Exemple",
      studentName: "Etudiant Test",
      matricule: "ETU-2026-0001",
      classeName: "L1 Informatique",
      academicYearLabel: "2026-2027",
      issuedAt: "2026-12-17T10:00:00.000Z",
      templateVersion: OFFICIAL_DOCUMENT_TEMPLATE_VERSION,
    },
  };
  const pdf = buildOfficialDocumentPdf(input);
  const text = new TextDecoder().decode(pdf);
  assert.ok(text.startsWith("%PDF-1.4"));
  assert.ok(text.includes("DOC-20261217-ABCD1234"));
  assert.ok(text.includes(`Version du modele : ${OFFICIAL_DOCUMENT_TEMPLATE_VERSION}`));
  assert.deepEqual(buildOfficialDocumentPdf(input), pdf);
});

test("legacy snapshots remain renderable without a template version", () => {
  const pdf = buildOfficialDocumentPdf({
    reference: "DOC-20261217-ABCD1234",
    type: "attestation_scolarite",
    snapshot: {
      schoolName: "Institut Exemple",
      studentName: "Etudiant Test",
      matricule: null,
      classeName: null,
      academicYearLabel: null,
      issuedAt: "2026-12-17T10:00:00.000Z",
    },
  });
  const text = new TextDecoder().decode(pdf);
  assert.ok(text.includes("DOC-20261217-ABCD1234"));
  assert.doesNotMatch(text, /Version du modele/);
});

test("official document download integrity matches only the issued PDF hash", () => {
  const pdf = buildOfficialDocumentPdf({
    reference: "DOC-20261217-ABCD1234",
    type: "attestation_scolarite",
    snapshot: {
      schoolName: "Institut Exemple",
      studentName: "Etudiant Test",
      matricule: null,
      classeName: null,
      academicYearLabel: null,
      issuedAt: "2026-12-17T10:00:00.000Z",
      templateVersion: OFFICIAL_DOCUMENT_TEMPLATE_VERSION,
    },
  });
  const hash = officialDocumentContentHash(pdf);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(matchesOfficialDocumentContentHash(pdf, hash), true);
  assert.equal(matchesOfficialDocumentContentHash(pdf, "0".repeat(64)), false);
  assert.equal(matchesOfficialDocumentContentHash(pdf, "invalid"), false);
  assert.equal(matchesOfficialDocumentContentHash(pdf, null), false);
});

test("migration: unique reference/token hash, immutable snapshot, revocation history", () => {
  const migration = readFileSync(
    "supabase/migrations/20261227000006_official_documents.sql",
    "utf8"
  );
  assert.match(migration, /reference text not null unique/);
  assert.match(migration, /verification_token_hash text not null unique/);
  assert.match(migration, /official_document_immutable/);
  assert.match(migration, /official_document_not_deletable/);
  assert.match(migration, /revocation_reason/);
  assert.doesNotMatch(migration, /grant .* to anon/);
});

test("routes: issuance gated, public verify rate-limited and minimal", () => {
  const issue = readFileSync(
    "src/app/api/schools/[slug]/official-documents/route.ts",
    "utf8"
  );
  const verify = readFileSync("src/app/api/documents/verify/route.ts", "utf8");
  assert.match(issue, /isGeneratableDocumentType/);
  assert.match(issue, /type_document_decision_metier_requise/);
  assert.match(issue, /templateVersion:\s*OFFICIAL_DOCUMENT_TEMPLATE_VERSION/);
  assert.match(verify, /public:documents:verify/);
  assert.match(verify, /publicVerificationView/);
  assert.doesNotMatch(verify, /snapshot/);
});

function executePublicVerificationRoute(options: {
  data?: Record<string, unknown> | null;
  error?: { message: string } | null;
  adminUnavailable?: boolean;
  rateLimited?: boolean;
}) {
  const routePath = "src/app/api/documents/verify/route.ts";
  const routeSource = readFileSync(routePath, "utf8");
  const compiled = ts.transpileModule(routeSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: routePath,
  });
  const calls = {
    rateLimit: 0,
    admin: 0,
    from: 0,
    selected: "",
    comparedColumn: "",
    comparedValue: "",
  };
  const json = (body: unknown, init?: ResponseInit) =>
    new Response(JSON.stringify(body), {
      status: init?.status ?? 200,
      headers: init?.headers,
    });
  const mockedRequire = (specifier: string) => {
    if (specifier === "node:crypto") return { createHash };
    if (specifier === "next/server") return { NextResponse: { json } };
    if (specifier === "@/lib/rate-limit") {
      return {
        applyRateLimit: () => {
          calls.rateLimit++;
          return { allowed: !options.rateLimited };
        },
      };
    }
    if (specifier === "@/lib/supabase-admin") {
      return {
        createSupabaseAdmin: () => {
          calls.admin++;
          if (options.adminUnavailable) throw new Error("synthetic admin unavailable");
          return {
            from: (table: string) => {
              assert.equal(table, "official_documents");
              calls.from++;
              const query = {
                select(columns: string) {
                  calls.selected = columns;
                  return query;
                },
                eq(column: string, value: string) {
                  calls.comparedColumn = column;
                  calls.comparedValue = value;
                  return query;
                },
                async maybeSingle() {
                  return { data: options.data ?? null, error: options.error ?? null };
                },
              };
              return query;
            },
          };
        },
      };
    }
    if (specifier === "@/lib/official-document") return { publicVerificationView };
    throw new Error(`Unexpected route dependency: ${specifier}`);
  };

  const routeExports: Record<string, unknown> = {};
  const routeModule = { exports: routeExports };
  runInNewContext(compiled.outputText, {
    exports: routeExports,
    module: routeModule,
    require: mockedRequire,
  });
  return {
    GET: routeModule.exports as {
      GET: (request: unknown) => Promise<Response>;
    },
    calls,
  };
}

test("executed public verification route returns revoked status without exposing snapshot data", async () => {
  const token = "synthetic-opaque-verification-token";
  const { GET, calls } = executePublicVerificationRoute({
    data: {
      status: "revoked",
      document_type: "attestation_scolarite",
      reference: "DOC-20261217-ABCD1234",
      issued_at: "2026-12-17T10:00:00.000Z",
      schools: [{ name: "Institut Exemple" }],
      student_name: "Donnée personnelle synthétique",
      snapshot: { matricule: "SYNTHETIC-001", grades: [18] },
    },
  });
  const response = await GET.GET({
    nextUrl: new URL(`https://univia.test/api/documents/verify?t=${encodeURIComponent(token)}`),
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    status: "revoked",
    school_name: "Institut Exemple",
    document_type: "attestation_scolarite",
    reference: "DOC-20261217-ABCD1234",
    issued_at: "2026-12-17T10:00:00.000Z",
  });
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  assert.equal(calls.comparedColumn, "verification_token_hash");
  assert.equal(
    calls.comparedValue,
    createHash("sha256").update(token).digest("hex")
  );
  assert.notEqual(calls.comparedValue, token);
  assert.equal(calls.selected, "status,document_type,reference,issued_at,schools(name)");
});

test("executed public verification route validates tokens, rate-limits and fails closed", async () => {
  const invalid = executePublicVerificationRoute({});
  for (const token of ["short", "x".repeat(129)]) {
    const response = await invalid.GET.GET({
      nextUrl: new URL(`https://univia.test/api/documents/verify?t=${token}`),
    });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "reference_inconnue" });
  }
  assert.equal(invalid.calls.admin, 0);

  const limited = executePublicVerificationRoute({ rateLimited: true });
  const limitedResponse = await limited.GET.GET({
    nextUrl: new URL("https://univia.test/api/documents/verify?t=synthetic-token-123"),
  });
  assert.equal(limitedResponse.status, 429);
  assert.equal(limited.calls.admin, 0);
  assert.equal(limited.calls.rateLimit, 1);

  const missing = executePublicVerificationRoute({ data: null });
  const missingResponse = await missing.GET.GET({
    nextUrl: new URL("https://univia.test/api/documents/verify?t=synthetic-token-123"),
  });
  assert.equal(missingResponse.status, 404);

  const failedQuery = executePublicVerificationRoute({ error: { message: "synthetic db failure" } });
  const failedResponse = await failedQuery.GET.GET({
    nextUrl: new URL("https://univia.test/api/documents/verify?t=synthetic-token-123"),
  });
  assert.equal(failedResponse.status, 503);

  const missingAdmin = executePublicVerificationRoute({ adminUnavailable: true });
  const adminFailureResponse = await missingAdmin.GET.GET({
    nextUrl: new URL("https://univia.test/api/documents/verify?t=synthetic-token-123"),
  });
  assert.equal(adminFailureResponse.status, 503);
});

test("student document download verifies the immutable hash before storage upload", () => {
  const download = readFileSync(
    "src/app/api/schools/[slug]/student-portal/documents/[id]/download/route.ts",
    "utf8"
  );
  assert.match(download, /snapshot,content_hash/);
  assert.match(download, /matchesOfficialDocumentContentHash\(pdf,\s*document\.content_hash\)/);
  assert.ok(
    download.indexOf("matchesOfficialDocumentContentHash") <
      download.indexOf('.upload(storagePath')
  );
});
