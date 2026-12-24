import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { isReglementDuplicate, validateReglement } from "@/lib/scolarite";
import { isIsoDate } from "@/lib/dashboard";
import { applyRateLimit } from "@/lib/rate-limit";
import { parseProviderReference } from "@/lib/payment-method";

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  // Détail individuel des paiements : comptabilité seule (#304), comme la
  // RLS accountant-only. finance_read (director/admin) ne donne que des
  // agrégats via /overview et les rapports mensuels.
  if (!roleCanAccess(access.role, "student_finance_read")) {
    return NextResponse.json({ error: "permission_finance_requise" }, { status: 403 });
  }
  const rl = applyRateLimit(request, { max: 40, windowMs: 60_000, keyPrefix: "tenant:accounting:payments:list" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const from = params.get("from");
  const to = params.get("to");
  const status = params.get("status");
  const methodType = params.get("method_type");
  const limit = Math.min(200, Math.max(1, Number(params.get("limit") ?? 100)));

  let query = access.supabase
    .from("payments")
    .select("id,student_id,fee_id,montant_gnf,recu_le,note,validation_status,payment_method_id,provider_reference,proof_status,recorded_by,validated_at,created_at,payment_methods(name,type),students(nom,prenom,matricule),fees(label)")
    .eq("school_id", access.school.id)
    .order("recu_le", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);
  if (from && isIsoDate(from)) query = query.gte("recu_le", from);
  if (to && isIsoDate(to)) query = query.lte("recu_le", to);
  if (status && ["pending", "validated", "rejected", "legacy"].includes(status)) query = query.eq("validation_status", status);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  let rows = (data ?? []) as Array<Record<string, unknown>>;
  if (methodType) {
    rows = rows.filter((row) => {
      const method = Array.isArray(row.payment_methods) ? row.payment_methods[0] : row.payment_methods;
      return method && typeof method === "object" && (method as { type?: string }).type === methodType;
    });
  }

  const response = NextResponse.json({ transactions: rows });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "finance_write")) {
    return NextResponse.json({ error: "permission_finance_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:accounting:payment" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as {
    student_id?: unknown;
    fee_id?: unknown;
    montant_gnf?: unknown;
    recu_le?: unknown;
    note?: unknown;
    confirm_duplicate?: unknown;
    idempotency_key?: unknown;
    payment_method_id?: unknown;
    provider_reference?: unknown;
  };
  if (typeof body.student_id !== "string" || !UUID.test(body.student_id) ||
      typeof body.fee_id !== "string" || !UUID.test(body.fee_id) ||
      (body.note !== undefined && body.note !== null &&
        (typeof body.note !== "string" || body.note.length > 500)) ||
      (body.confirm_duplicate !== undefined && typeof body.confirm_duplicate !== "boolean") ||
      (body.idempotency_key !== undefined && body.idempotency_key !== null &&
        (typeof body.idempotency_key !== "string" || !UUID.test(body.idempotency_key))) ||
      (body.payment_method_id !== undefined && body.payment_method_id !== null &&
        (typeof body.payment_method_id !== "string" || !UUID.test(body.payment_method_id)))) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  // #313 : moyen configurǸ par l'Ǹtablissement + rǸfǸrence prestataire
  // optionnelle (preuve �� examiner, jamais une validation automatique).
  const providerReference = parseProviderReference(body.provider_reference);
  if (!providerReference.ok) {
    return NextResponse.json({ error: providerReference.error }, { status: 400 });
  }
  const valid = validateReglement(body);
  if (!valid.ok) return NextResponse.json({ error: valid.error }, { status: 400 });
  if (!isIsoDate(String(body.recu_le))) return NextResponse.json({ error: "date_invalide" }, { status: 400 });

  // Accountants may record a payment without receiving unrestricted access to
  // student records. The service client verifies only the two submitted IDs,
  // scoped to the already-authorized school, and never returns student data.
  let admin;
  try { admin = createSupabaseAdmin(); } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
  const [{ data: student, error: studentError }, { data: fee, error: feeError }] = await Promise.all([
    admin.from("students").select("id,classe_id,is_demo")
      .eq("id", body.student_id).eq("school_id", access.school.id).is("archived_at", null).maybeSingle(),
    admin.from("fees").select("id,classe_id")
      .eq("id", body.fee_id).eq("school_id", access.school.id).maybeSingle(),
  ]);
  if (studentError || feeError) return NextResponse.json({ error: "verification_dossiers_impossible" }, { status: 500 });
  if (!student || !fee || student.classe_id !== fee.classe_id || Boolean(student.is_demo) !== access.school.is_demo) {
    return NextResponse.json({ error: "eleve_ou_frais_invalide" }, { status: 400 });
  }

  const { data: existing, error: readError } = await access.supabase.from("payments")
    .select("id,student_id,fee_id,montant_gnf,recu_le,note")
    .eq("school_id", access.school.id)
    .eq("student_id", body.student_id)
    .eq("fee_id", body.fee_id);
  if (readError) return NextResponse.json({ error: "verification_doublon_impossible" }, { status: 500 });

  const duplicate = isReglementDuplicate((existing ?? []) as never, {
    student_id: body.student_id as string,
    fee_id: body.fee_id as string,
    montant_gnf: body.montant_gnf as number,
    recu_le: body.recu_le as string,
  });

  // A suspected double payment is never persisted silently: the accountant must
  // confirm it explicitly. Two genuinely distinct payments (a second installment
  // on another date, or another amount) are not flagged and go through
  // unchanged. `confirm_duplicate` is the pre-persistence confirmation required
  // by the accounting workflow.
  if (duplicate && body.confirm_duplicate !== true) {
    return NextResponse.json({
      error: "doublon_confirme",
      doublon: true,
      candidat: {
        student_id: body.student_id,
        fee_id: body.fee_id,
        montant_gnf: body.montant_gnf,
        recu_le: body.recu_le,
      },
    }, { status: 409 });
  }

  // #302 : un paiement nouvellement enregistrǸ reste en attente de
  // validation comptable explicite ; il ne compte pas dans les encaissǸs
  // et ne donne pas droit �� un re��u avant dǸcision.
  const { data, error } = await access.supabase.from("payments").insert({
    school_id: access.school.id,
    student_id: body.student_id as string,
    fee_id: body.fee_id as string,
    montant_gnf: body.montant_gnf as number,
    recu_le: body.recu_le as string,
    note: typeof body.note === "string" ? body.note.trim() || null : null,
    validation_status: "pending",
    payment_method_id: typeof body.payment_method_id === "string" ? body.payment_method_id : null,
    provider_reference: providerReference.reference,
    proof_status: providerReference.reference ? "declared" : "none",
    recorded_by: access.userId,
    idempotency_key: typeof body.idempotency_key === "string" ? body.idempotency_key : null,
  }).select("id,student_id,fee_id,montant_gnf,recu_le,note,validation_status").single();
  if (error) {
    // Retry technique avec la mǦme clǸ d'idempotence : renvoyer la ligne
    // dǸj�� crǸǸe au lieu d'un doublon ou d'une erreur opaque.
    if (typeof body.idempotency_key === "string") {
      const { data: prior } = await access.supabase.from("payments")
        .select("id,student_id,fee_id,montant_gnf,recu_le,note,validation_status")
        .eq("school_id", access.school.id)
        .eq("idempotency_key", body.idempotency_key)
        .maybeSingle();
      if (prior) {
        const replay = NextResponse.json({ payment: prior, doublon: false, idempotent_replay: true }, { status: 200 });
        if (access.session) setSessionCookies(replay, access.session);
        return replay;
      }
    }
    return NextResponse.json({ error: "reglement_impossible" }, { status: 500 });
  }

  const response = NextResponse.json({ payment: data, doublon: duplicate }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
