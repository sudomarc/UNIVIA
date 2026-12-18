import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
  DATE_PATTERN,
} from "@/lib/academic-route-auth";
import {
  checkCashClosureInput,
  closureDiscrepancy,
  summarizeCashClosure,
} from "@/lib/cash-closure";

type Context = { params: Promise<{ slug: string }> };
const COLUMNS =
  "id,school_id,closure_date,collected_gnf,cash_expected_gnf,counted_cash_gnf,discrepancy_gnf,payments_count,by_method,note,closed_by,created_at";

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205" || code === "42703";
}

/**
 * Clôture de journée (#536), comptabilité : totaux recalculés côté
 * serveur depuis les paiements validés du jour, espèces comptées par
 * le caissier, écart explicite. Une clôture par jour, rejeu refusé.
 * Repli 503 tant que la migration 20261228000002 n'est pas appliquée.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, ["finance_write"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:cash-closure" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });
  const checked = checkCashClosureInput(body);
  if (!checked.ok) return tenantJson(access, { error: checked.error }, { status: 400 });
  const closureDate = typeof body.closure_date === "string" && DATE_PATTERN.test(body.closure_date)
    ? body.closure_date
    : new Date().toISOString().slice(0, 10);

  const [paymentsResult, methodsResult] = await Promise.all([
    access.supabase.from("payments")
      .select("montant_gnf,validation_status,payment_method_id,recu_le")
      .eq("school_id", access.school.id)
      .gte("recu_le", closureDate).lt("recu_le", closureDate + "T23:59:59.999Z"),
    access.supabase.from("payment_methods")
      .select("id,type").eq("school_id", access.school.id),
  ]);
  if (paymentsResult.error) {
    return tenantJson(access, { error: "paiements_indisponibles" }, { status: 500 });
  }
  const methodType = new Map((methodsResult.data ?? []).map((m) => [m.id, m.type]));
  const summary = summarizeCashClosure(
    (paymentsResult.data ?? []).map((payment) => ({
      montant_gnf: Number(payment.montant_gnf ?? 0),
      validation_status: payment.validation_status,
      method: payment.payment_method_id ? methodType.get(payment.payment_method_id) ?? "other" : null,
      recu_le: payment.recu_le,
    }))
  );
  const discrepancy = closureDiscrepancy(summary, checked.countedCashGnf);
  if (discrepancy !== 0 && !checked.note) {
    return tenantJson(access, { error: "note_requise_si_ecart", discrepancy_gnf: discrepancy }, { status: 400 });
  }

  const { data, error } = await access.supabase
    .from("cash_closures")
    .insert({
      school_id: access.school.id,
      closure_date: closureDate,
      collected_gnf: summary.collectedGnf,
      cash_expected_gnf: summary.cashExpectedGnf,
      counted_cash_gnf: checked.countedCashGnf,
      discrepancy_gnf: discrepancy,
      payments_count: summary.paymentsCount,
      by_method: summary.byMethod,
      note: checked.note,
      closed_by: access.userId,
    })
    .select(COLUMNS).single();
  if (error) {
    if (error.code === "23505") {
      return tenantJson(access, { error: "journee_deja_cloturee" }, { status: 409 });
    }
    const missing = isMissingTable(error.code);
    return tenantJson(access, { error: missing ? "fonctionnalite_non_deployee" : "cloture_non_enregistree" }, { status: missing ? 503 : 500 });
  }
  return tenantJson(access, { closure: data }, { status: 201 });
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, ["finance_read"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  const { data, error } = await access.supabase
    .from("cash_closures").select(COLUMNS)
    .eq("school_id", access.school.id)
    .order("closure_date", { ascending: false }).limit(60);
  if (error) {
    const missing = isMissingTable(error.code);
    return tenantJson(access, { error: missing ? "fonctionnalite_non_deployee" : "clotures_indisponibles" }, { status: missing ? 503 : 500 });
  }
  return tenantJson(access, { closures: data ?? [] });
}
