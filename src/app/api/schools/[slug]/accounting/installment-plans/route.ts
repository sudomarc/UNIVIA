import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { buildInstallmentPlan } from "@/lib/payment-method";

/**
 * Échéanciers étudiants (#313) — comptabilité seule.
 * POST : crée le plan de versements d'un étudiant pour un frais
 *        { student_id, fee_id, count, first_due_date, interval_days }.
 *        Le total du plan est le montant du frais ; la somme des
 *        versements l'égale exactement. Intégral = count 1, partiel
 *        libre = paiements successifs sans plan (#302).
 * GET  : échéanciers du tenant (?student_id= optionnel).
 */

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function authorize(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return { ok: false as const, response: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  }
  if (!roleCanAccess(auth.access.role, "finance_write")) {
    return { ok: false as const, response: NextResponse.json({ error: "permission_finance_requise" }, { status: 403 }) };
  }
  return { ok: true as const, access: auth.access };
}

export async function GET(request: NextRequest, context: Context) {
  const auth = await authorize(request, context);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  let query = access.supabase
    .from("installments")
    .select("id,fee_id,student_id,installment_number,total_installments,amount_gnf,due_date,status")
    .eq("school_id", access.school.id)
    .order("due_date");
  const studentId = request.nextUrl.searchParams.get("student_id");
  if (studentId) {
    if (!UUID.test(studentId)) {
      return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
    }
    query = query.eq("student_id", studentId);
  }
  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "echeanciers_indisponibles" }, { status: 500 });

  const response = NextResponse.json({ installments: data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const auth = await authorize(request, context);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rateLimit = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:installment-plans",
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
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as {
    student_id?: unknown;
    fee_id?: unknown;
    count?: unknown;
    first_due_date?: unknown;
    interval_days?: unknown;
  };
  if (
    typeof body.student_id !== "string" || !UUID.test(body.student_id) ||
    typeof body.fee_id !== "string" || !UUID.test(body.fee_id) ||
    typeof body.count !== "number" ||
    typeof body.first_due_date !== "string" ||
    typeof body.interval_days !== "number"
  ) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const [{ data: student, error: studentError }, { data: fee, error: feeError }] =
    await Promise.all([
      access.supabase.from("students").select("id,classe_id")
        .eq("id", body.student_id).eq("school_id", access.school.id)
        .is("archived_at", null).maybeSingle(),
      access.supabase.from("fees").select("id,classe_id,montant_gnf")
        .eq("id", body.fee_id).eq("school_id", access.school.id).maybeSingle(),
    ]);
  if (studentError || feeError) {
    return NextResponse.json({ error: "verification_impossible" }, { status: 500 });
  }
  if (!student || !fee || student.classe_id !== fee.classe_id) {
    return NextResponse.json({ error: "eleve_ou_frais_invalide" }, { status: 400 });
  }

  const plan = buildInstallmentPlan({
    totalGnf: fee.montant_gnf as number,
    count: body.count,
    firstDueDate: body.first_due_date,
    intervalDays: body.interval_days,
  });
  if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: 400 });

  const { data, error } = await access.supabase
    .from("installments")
    .insert(
      plan.entries.map((entry) => ({
        school_id: access.school.id,
        fee_id: body.fee_id as string,
        student_id: body.student_id as string,
        installment_number: entry.installment_number,
        total_installments: entry.total_installments,
        amount_gnf: entry.amount_gnf,
        due_date: entry.due_date,
        status: "pending",
      }))
    )
    .select("id,fee_id,student_id,installment_number,total_installments,amount_gnf,due_date,status");
  if (error) {
    const status = error.code === "23505" ? 409 : 500;
    return NextResponse.json({ error: "creation_echeancier_impossible" }, { status });
  }

  const response = NextResponse.json({ installments: data ?? [] }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
