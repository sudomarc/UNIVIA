import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import {
  allocateStudentCredit,
  creditBalance,
  detectOverpayment,
} from "../src/lib/student-credit.ts";
import { roleCanAccess, type SchoolRole } from "../src/lib/school-permissions.ts";

/**
 * #303 — crédit étudiant : ledger immuable, affectation automatique
 * atomique, priorité obligatoire, reliquat exact, comptabilité seule.
 * Preuves locales pures/statiques ; PostgreSQL éphémère et Production
 * autorisée restent hors preuve.
 */

test("balance is derived from immutable ledger entries", () => {
  assert.equal(
    creditBalance([
      { entry_type: "credit_created", amount_gnf: 50_000 },
      { entry_type: "credit_applied", amount_gnf: 30_000 },
      { entry_type: "correction", amount_gnf: 5_000 },
      { entry_type: "credit_cancelled", amount_gnf: 5_000 },
    ]),
    20_000
  );
  assert.equal(creditBalance([]), 0);
});

test("mandatory fees are served before optional ones, then nearest due date", () => {
  const result = allocateStudentCredit(100_000, [
    { fee_id: "opt", due_gnf: 80_000, mandatory: false, due_date: "2026-12-01" },
    { fee_id: "mand-late", due_gnf: 60_000, mandatory: true, due_date: "2027-02-01" },
    { fee_id: "mand-early", due_gnf: 60_000, mandatory: true, due_date: "2027-01-01" },
  ]);
  assert.deepEqual(
    result.allocations.map((a) => [a.fee_id, a.applied_gnf, a.remaining_due_gnf]),
    [
      ["mand-early", 60_000, 0],
      ["mand-late", 40_000, 20_000],
    ]
  );
  assert.equal(result.total_applied_gnf, 100_000);
  assert.equal(result.remaining_credit_gnf, 0);
});

test("insufficient credit leaves an exact remainder; excess stays as credit", () => {
  const partial = allocateStudentCredit(30_000, [
    { fee_id: "f1", due_gnf: 100_000, mandatory: true },
  ]);
  assert.deepEqual(partial.allocations, [
    { fee_id: "f1", applied_gnf: 30_000, remaining_due_gnf: 70_000 },
  ]);

  const excess = allocateStudentCredit(150_000, [
    { fee_id: "f1", due_gnf: 100_000, mandatory: true },
    { fee_id: "f2", due_gnf: 0, mandatory: true },
  ]);
  assert.equal(excess.total_applied_gnf, 100_000);
  assert.equal(excess.remaining_credit_gnf, 50_000);
});

test("overpayment is detected once, from collected amounts only", () => {
  assert.equal(
    detectOverpayment({ feeAmountGnf: 200_000, collectedGnf: 250_000, alreadyCreditedGnf: 0 }),
    50_000
  );
  assert.equal(
    detectOverpayment({ feeAmountGnf: 200_000, collectedGnf: 250_000, alreadyCreditedGnf: 50_000 }),
    0
  );
  assert.equal(
    detectOverpayment({ feeAmountGnf: 200_000, collectedGnf: 150_000, alreadyCreditedGnf: 0 }),
    0
  );
});

test("migration: immutable ledger, accountant-only, atomic idempotent RPCs", () => {
  const migration = readFileSync(
    "supabase/migrations/20261227000001_student_credit_ledger.sql",
    "utf8"
  );
  assert.match(migration, /create table if not exists public\.student_credit_ledger/);
  assert.match(migration, /unique \(school_id, idempotency_key\)/);
  assert.match(migration, /student_credit_ledger_immutable/);
  assert.match(migration, /before update or delete on public\.student_credit_ledger/);
  assert.match(
    migration,
    /create policy "accountant manage student credit ledger"[\s\S]*current_school_role\(\)\) = 'accountant'/
  );
  assert.match(migration, /create or replace function public\.apply_student_credit/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /create or replace function public\.create_student_credit_from_payment/);
  assert.match(migration, /validation_status in \('validated', 'legacy'\)/);
  assert.doesNotMatch(migration, /is_platform_admin/);
});

test("credit routes are accountant-only and validation creates overpayment credit", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/accounting/students/[id]/credit/route.ts",
    "utf8"
  );
  const validation = readFileSync(
    "src/app/api/schools/[slug]/accounting/payments/[id]/validation/route.ts",
    "utf8"
  );
  assert.match(route, /"student_finance_read"/);
  assert.match(route, /"finance_write"/);
  assert.match(route, /apply_student_credit/);
  assert.match(validation, /create_student_credit_from_payment/);
});

test("accounting UI exposes the ledger to selected students and gates mutations by role", () => {
  const panel = readFileSync("src/components/schools/StudentCreditPanel.tsx", "utf8");
  const workspace = readFileSync(
    "src/components/schools/AccountingWorkspace.tsx",
    "utf8"
  );
  const page = readFileSync("src/app/[slug]/accounting/page.tsx", "utf8");

  assert.match(workspace, /selectedStudent && studentCreditAvailable/);
  assert.match(panel, /cache: "no-store"/);
  assert.match(panel, /applyKey\.current \?\?= `ui:\$\{studentId\}:\$\{crypto\.randomUUID\(\)\}`/);
  assert.match(panel, /body: JSON\.stringify\(body\)/);
  assert.match(panel, /\{canManage \?/);
  assert.match(panel, /ledger\.expired_pending_gnf > 0/);
  assert.match(page, /canManageStudentCredit=\{roleCanAccess\(access\.role, "finance_write"\)\}/);
});

test("latest credit-apply migration treats idempotency keys as exact student-scoped data", () => {
  const migration = readFileSync(
    "supabase/migrations/20270105000200_student_credit_exact_idempotency.sql",
    "utf8"
  );
  assert.match(migration, /v_idempotency_prefix := 'apply:' \|\| p_idempotency_key \|\| ':'/);
  assert.match(migration, /l\.student_id = p_student_id/);
  assert.match(migration, /left\(l\.idempotency_key, char_length\(v_idempotency_prefix\)\) = v_idempotency_prefix/);
  assert.doesNotMatch(migration, /idempotency_key like/i);
});

test("credit-apply retries return the current fee remainder instead of a fabricated zero", () => {
  const migration = readFileSync(
    "supabase/migrations/20270105000300_student_credit_replay_balance.sql",
    "utf8"
  );
  const replayStart = migration.indexOf("if exists (");
  const replayEnd = migration.indexOf("return;\n  end if;", replayStart);
  assert.ok(replayStart >= 0 && replayEnd > replayStart, "idempotent replay branch must exist");
  const replay = migration.slice(replayStart, replayEnd);

  assert.match(replay, /greatest\([\s\S]*coalesce\(f\.montant_gnf, 0\)/);
  assert.match(replay, /p\.validation_status in \('validated', 'legacy'\)/);
  assert.match(replay, /applied\.entry_type = 'credit_applied'/);
  assert.doesNotMatch(replay, /select l\.fee_id,\s*l\.amount_gnf,\s*0/i);
});

test("the latest credit-apply migration keeps mandatory fees ahead of optional ones", () => {
  const migration = readFileSync(
    "supabase/migrations/20270105000400_student_credit_mandatory_priority.sql",
    "utf8"
  );
  assert.match(migration, /case when f\.category = 'mandatory' then 0 else 1 end/i);
  assert.match(migration, /order by\s+case when f\.category = 'mandatory' then 0 else 1 end,\s*f\.echeance nulls last/i);
});

test("executed credit API returns 403 to non-accountants before touching the ledger", async () => {
  const routePath = "src/app/api/schools/[slug]/accounting/students/[id]/credit/route.ts";
  const routeSource = readFileSync(routePath, "utf8");
  const compiled = ts.transpileModule(routeSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: routePath,
  });
  const roles: SchoolRole[] = [
    "director",
    "admin",
    "registrar",
    "teacher",
    "admissions",
    "attendance_agent",
  ];

  for (const role of roles) {
    assert.equal(roleCanAccess(role, "student_finance_read"), false, `${role} must not read credit details`);
    assert.equal(roleCanAccess(role, "finance_write"), false, `${role} must not mutate credits`);

    let ledgerAccesses = 0;
    let rpcCalls = 0;
    let rateLimitCalls = 0;
    let bodyReads = 0;
    let accessChecks = 0;
    let tokenReads = 0;

    const responseJson = (body: unknown, init?: ResponseInit) =>
      new Response(JSON.stringify(body), {
        status: init?.status ?? 200,
        headers: { "content-type": "application/json" },
      });
    const mockedRequire = (specifier: string) => {
      if (specifier === "next/server") return { NextResponse: { json: responseJson } };
      if (specifier === "@/lib/auth") {
        return {
          REFRESH_COOKIE: "refresh-token",
          requestAccessToken: () => {
            tokenReads++;
            return "synthetic-access-token";
          },
          setSessionCookies: () => {
            throw new Error("session cookies must not be changed on denied access");
          },
        };
      }
      if (specifier === "@/lib/school-access") {
        return {
          resolveSchoolAccess: async (token: string, slug: string) => {
            accessChecks++;
            assert.equal(token, "synthetic-access-token");
            assert.equal(slug, "ecole-fictive");
            return {
              ok: true,
              access: {
                role,
                school: { id: "11111111-1111-4111-8111-111111111111" },
                supabase: {
                  from: () => {
                    ledgerAccesses++;
                    throw new Error("denied role reached the ledger");
                  },
                  rpc: () => {
                    rpcCalls++;
                    throw new Error("denied role reached a credit RPC");
                  },
                },
              },
            };
          },
        };
      }
      if (specifier === "@/lib/school-permissions") return { roleCanAccess };
      if (specifier === "@/lib/rate-limit") {
        return {
          applyRateLimit: () => {
            rateLimitCalls++;
            return { allowed: true };
          },
        };
      }
      if (specifier === "@/lib/student-credit") {
        return {
          availableCreditBalance: () => { throw new Error("credit balance must not be read"); },
          creditBalance: () => { throw new Error("ledger balance must not be read"); },
          planCreditExpiry: () => { throw new Error("credit expiry must not be read"); },
        };
      }
      throw new Error(`Unexpected route dependency: ${specifier}`);
    };

    const exports: Record<string, unknown> = {};
    const mockModule = { exports };
    runInNewContext(compiled.outputText, {
      exports,
      module: mockModule,
      require: mockedRequire,
    });
    const handlers = mockModule.exports as {
      GET: (request: unknown, context: unknown) => Promise<Response>;
      POST: (request: unknown, context: unknown) => Promise<Response>;
    };
    const context = {
      params: Promise.resolve({
        slug: "ecole-fictive",
        id: "22222222-2222-4222-8222-222222222222",
      }),
    };
    const makeRequest = () => ({
      cookies: { get: () => undefined },
      async json() {
        bodyReads++;
        return { idempotency_key: "synthetic-key-123" };
      },
    });

    for (const [method, handler] of [["GET", handlers.GET], ["POST", handlers.POST]] as const) {
      const response = await handler(makeRequest(), context);
      assert.equal(response.status, 403, `${method} must deny ${role}`);
      assert.deepEqual(await response.json(), { error: "permission_finance_requise" });
    }

    assert.equal(tokenReads, 2, "GET and POST must resolve their authentication token");
    assert.equal(accessChecks, 2, "GET and POST must resolve access for the requested school");
    assert.equal(ledgerAccesses, 0, `${role} must not query the ledger`);
    assert.equal(rpcCalls, 0, `${role} must not invoke a credit RPC`);
    assert.equal(rateLimitCalls, 0, `${role} must be rejected before mutation handling`);
    assert.equal(bodyReads, 0, `${role} POST body must not be processed`);
  }

  assert.equal(roleCanAccess("accountant", "student_finance_read"), true);
  assert.equal(roleCanAccess("accountant", "finance_write"), true);
});
