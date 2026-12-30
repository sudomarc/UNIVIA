import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  buildInstallmentPlan,
  parseInstallmentPlanChange,
} from "@/lib/payment-method";

/**
 * Échéanciers étudiants (#313) — comptabilité seule.
 * POST : crée le plan de versements d'un étudiant pour un frais
 *        { student_id, fee_id, count, first_due_date, interval_days }.
 *        Le total du plan est le montant du frais ; la somme des
 *        versements l'égale exactement. Intégral = count 1, partiel
 *        libre = paiements successifs sans plan (#302).
 * GET  : échéanciers du tenant (?student_id= optionnel), historique
 *        des révisions inclus (superseded/cancelled conservés).
 * PATCH: modification (nouvelle révision sur le reste dû exact) ou
 *        annulation, motif obligatoire, jamais de suppression (#313).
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

  const studentId = request.nextUrl.searchParams.get("student_id");
  if (studentId && !UUID.test(studentId)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }
  const baseFields =
    "id,fee_id,student_id,installment_number,total_installments,amount_gnf,due_date,status,students(nom,prenom),fees(libelle,montant_gnf)";
  const runQuery = (fields: string) => {
    let query = access.supabase
      .from("installments")
      .select(fields)
      .eq("school_id", access.school.id)
      .order("due_date");
    if (studentId) query = query.eq("student_id", studentId);
    return query;
  };
  let { data, error } = await runQuery(
    `${baseFields},plan_revision,change_reason,changed_by,changed_at`
  );
  if (error && (error as { code?: string }).code === "42703") {
    // Migration des révisions non appliquée : lecture historique inchangée.
    ({ data, error } = await runQuery(baseFields));
  }
  if (error) return NextResponse.json({ error: "echeanciers_indisponibles" }, { status: 500 });

  const installments = ((data ?? []) as unknown as Record<string, unknown>[]).map(
    (row) => {
      const student = row.students as { nom?: string; prenom?: string } | null;
      const fee = row.fees as { libelle?: string; montant_gnf?: number } | null;
      const { students: _students, fees: _fees, ...rest } = row;
      void _students;
      void _fees;
      return {
        ...rest,
        student_name: student
          ? [student.prenom, student.nom].filter(Boolean).join(" ") || null
          : null,
        fee_label: fee?.libelle ?? null,
        fee_amount_gnf: fee?.montant_gnf ?? null,
      };
    }
  );
  const response = NextResponse.json({ installments });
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

const RPC_ERROR_STATUS: Record<string, number> = {
  permission_finance_requise: 403,
  echeancier_introuvable: 404,
  echeancier_solde: 409,
  motif_changement_echeancier_requis: 400,
  champs_invalides: 400,
  montant_echeancier_invalide: 422,
};

export async function PATCH(request: NextRequest, context: Context) {
  const auth = await authorize(request, context);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rateLimit = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:installment-plans:change",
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
  const body = payload as Record<string, unknown>;
  if (
    typeof body.student_id !== "string" || !UUID.test(body.student_id) ||
    typeof body.fee_id !== "string" || !UUID.test(body.fee_id)
  ) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }
  const change = parseInstallmentPlanChange(body);
  if (!change.ok) return NextResponse.json({ error: change.error }, { status: 400 });

  const { data, error } =
    change.action === "cancel"
      ? await access.supabase.rpc("cancel_installment_plan", {
          p_student_id: body.student_id,
          p_fee_id: body.fee_id,
          p_reason: change.reason,
        })
      : await access.supabase.rpc("modify_installment_plan", {
          p_student_id: body.student_id,
          p_fee_id: body.fee_id,
          p_count: change.count,
          p_first_due_date: change.firstDueDate,
          p_interval_days: change.intervalDays,
          p_reason: change.reason,
        });
  if (error) {
    const code = (error as { code?: string }).code;
    if (code === "PGRST202" || code === "42883") {
      return NextResponse.json(
        { error: "fonctionnalite_non_deployee" },
        { status: 503 }
      );
    }
    const known = Object.keys(RPC_ERROR_STATUS).find((key) =>
      error.message?.includes(key)
    );
    if (known) {
      return NextResponse.json({ error: known }, { status: RPC_ERROR_STATUS[known] });
    }
    return NextResponse.json(
      { error: "changement_echeancier_impossible" },
      { status: 500 }
    );
  }

  const response = NextResponse.json(
    change.action === "cancel"
      ? { cancelled: data }
      : { plan: data, installments: (data as { installments?: unknown })?.installments ?? [] }
  );
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
