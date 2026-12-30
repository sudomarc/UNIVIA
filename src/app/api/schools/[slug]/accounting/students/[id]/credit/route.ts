import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  availableCreditBalance,
  creditBalance,
  planCreditExpiry,
  type CreditLedgerEntry,
} from "@/lib/student-credit";

/**
 * Crédit étudiant (#303) — comptabilité seule (`student_finance_read` pour
 * la lecture du détail, `finance_write` pour l'affectation).
 *
 * GET  : solde utilisable (lots expirés en fin d'année scolaire exclus,
 *        décision Patrick 2026-12-30) + historique des écritures.
 * POST : affectation automatique atomique via RPC `apply_student_credit`
 *        (verrou par étudiant, idempotence par clé client ; les lots
 *        expirés sont soldés avant affectation). Corps :
 *        { idempotency_key: string }. Avec { action: "expire" } :
 *        clôture explicite des lots expirés via `expire_student_credit`.
 */

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function authorize(request: NextRequest, context: Context, capability: "student_finance_read" | "finance_write") {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) {
    return { ok: false as const, response: NextResponse.json({ error: "identifiant_invalide" }, { status: 400 }) };
  }
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return { ok: false as const, response: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  }
  if (!roleCanAccess(auth.access.role, capability)) {
    return { ok: false as const, response: NextResponse.json({ error: "permission_finance_requise" }, { status: 403 }) };
  }
  return { ok: true as const, access: auth.access, studentId: id };
}

export async function GET(request: NextRequest, context: Context) {
  const auth = await authorize(request, context, "student_finance_read");
  if (!auth.ok) return auth.response;
  const { access, studentId } = auth;

  let data: unknown[] | null;
  let error: { message: string } | null;
  ({ data, error } = await access.supabase
    .from("student_credit_ledger")
    .select("id,entry_type,amount_gnf,payment_id,fee_id,academic_year_id,expires_on,reason,created_at")
    .eq("school_id", access.school.id)
    .eq("student_id", studentId)
    .order("created_at", { ascending: true }));
  if (error) {
    // Migration d'expiration (20270104000000) pas encore appliquée :
    // repli sur l'ancien schéma, lots sans date = pas d'expiration.
    ({ data, error } = await access.supabase
      .from("student_credit_ledger")
      .select("id,entry_type,amount_gnf,payment_id,fee_id,reason,created_at")
      .eq("school_id", access.school.id)
      .eq("student_id", studentId)
      .order("created_at", { ascending: true }));
  }
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const entries = (data ?? []) as CreditLedgerEntry[];
  const today = new Date().toISOString().slice(0, 10);
  const response = NextResponse.json({
    student_id: studentId,
    // Solde utilisable : un lot d'année scolaire terminée ne compte plus,
    // même avant le passage de l'écriture credit_expired.
    balance_gnf: availableCreditBalance(entries, today),
    ledger_balance_gnf: creditBalance(entries),
    expired_pending_gnf: planCreditExpiry(entries, today).reduce(
      (sum, write) => sum + write.amount_gnf,
      0
    ),
    entries: data ?? [],
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const auth = await authorize(request, context, "finance_write");
  if (!auth.ok) return auth.response;
  const { access, studentId } = auth;

  const rateLimit = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:student-credit-apply",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = (payload ?? {}) as { idempotency_key?: unknown; action?: unknown };
  if (body.action === "expire") {
    const { data, error } = await access.supabase.rpc("expire_student_credit", {
      p_student_id: studentId,
    });
    if (error) {
      const status = error.message.includes("student_not_found") ? 404 : 500;
      return NextResponse.json({ error: "expiration_credit_impossible" }, { status });
    }
    const response = NextResponse.json({ expired_gnf: data ?? 0 });
    if (access.session) setSessionCookies(response, access.session);
    return response;
  }
  if (
    typeof body.idempotency_key !== "string" ||
    body.idempotency_key.trim().length < 8 ||
    body.idempotency_key.trim().length > 120
  ) {
    return NextResponse.json({ error: "cle_idempotence_requise" }, { status: 400 });
  }

  const { data, error } = await access.supabase.rpc("apply_student_credit", {
    p_student_id: studentId,
    p_idempotency_key: body.idempotency_key.trim(),
  });
  if (error) {
    const status = error.message.includes("student_not_found") ? 404 : 500;
    return NextResponse.json({ error: "affectation_credit_impossible" }, { status });
  }

  const response = NextResponse.json({ allocations: data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
