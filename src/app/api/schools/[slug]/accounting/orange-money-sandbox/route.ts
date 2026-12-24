import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import {
  initiateSandboxFromServer,
  readSandboxConfig,
} from "@/lib/orange-money-server";

type Context = { params: Promise<{ slug: string }> };

/**
 * Orange Money SANDBOX (#587) — comptabilité seule (finance_write).
 * POST : initie une transaction de simulation rapprochée d'un étudiant
 * et d'un frais du tenant. GET : transactions et exceptions à traiter.
 * Aucun argent réel : sandbox désactivé par défaut (fail closed),
 * mode live toujours refusé. 503 tant que la migration 20270102000000
 * n'est pas appliquée en Production.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const rl = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:orange-money-sandbox",
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "finance_write",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const config = readSandboxConfig();
  if (!config.ok) {
    return tenantJson(access, { error: config.error }, { status: 503 });
  }
  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });
  const studentId = typeof body.student_id === "string" ? body.student_id : "";
  const feeId = typeof body.fee_id === "string" ? body.fee_id : "";
  const amountGnf = typeof body.amount_gnf === "number" ? body.amount_gnf : NaN;
  if (!UUID_PATTERN.test(studentId) || !UUID_PATTERN.test(feeId)) {
    return tenantJson(access, { error: "identifiants_invalides" }, { status: 400 });
  }
  try {
    const result = await initiateSandboxFromServer({
      schoolId: access.school.id,
      schoolSlug: access.school.slug,
      studentId,
      feeId,
      amountGnf,
      initiatedBy: access.userId,
      newTransactionId: () => `om-sbx-${randomUUID()}`,
    });
    if (!result.ok) {
      const status =
        result.error === "sandbox_non_configure" ||
        result.error === "paiement_reel_non_autorise"
          ? 503
          : result.error === "doublon_rejete"
            ? 409
            : 422;
      return tenantJson(access, { error: result.error }, { status });
    }
    return tenantJson(
      access,
      { mode: "sandbox", real_money: false, transaction: result.transaction },
      { status: 201 }
    );
  } catch (error) {
    const missing =
      error instanceof Error && error.message === "fonctionnalite_non_deployee";
    return tenantJson(
      access,
      { error: missing ? "fonctionnalite_non_deployee" : "sandbox_indisponible" },
      { status: missing ? 503 : 500 }
    );
  }
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const rl = applyRateLimit(request, {
    max: 40,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:orange-money-sandbox:list",
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "finance_write",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const admin = createSupabaseAdmin();
  const { data, error } = await admin
    .from("orange_money_sandbox_transactions")
    .select(
      "id,student_id,fee_id,transaction_id,provider_reference,amount_gnf,mode,status,exception_code,payment_id,receipt_reference,balance_after_gnf,confirmed_at,reconciled_at,created_at"
    )
    .eq("school_id", access.school.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    const missing = error.code === "42P01" || error.code === "PGRST205";
    return tenantJson(
      access,
      { error: missing ? "fonctionnalite_non_deployee" : "sandbox_indisponible" },
      { status: missing ? 503 : 500 }
    );
  }
  return tenantJson(access, {
    mode: "sandbox",
    real_money: false,
    transactions: data ?? [],
    exceptions: (data ?? []).filter((row) => row.status === "exception"),
  });
}
