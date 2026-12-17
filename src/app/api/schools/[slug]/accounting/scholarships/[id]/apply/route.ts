import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  isScholarshipApplicable,
  scholarshipAmountForFee,
  type ScholarshipStatus,
} from "@/lib/scholarship";

/**
 * POST .../accounting/scholarships/[id]/apply (#314)
 * Application par la comptabilité uniquement, exactement une fois par
 * décision/étudiant/frais (contrainte unique). Corps : { fee_id }.
 * La comptabilité ne peut ni attribuer ni modifier la décision.
 */

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }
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

  const rateLimit = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:scholarship-apply",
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
  const body = (payload ?? {}) as { fee_id?: unknown };
  if (typeof body.fee_id !== "string" || !UUID.test(body.fee_id)) {
    return NextResponse.json({ error: "frais_invalide" }, { status: 400 });
  }

  const [{ data: scholarship, error: scholarshipError }, { data: fee, error: feeError }] =
    await Promise.all([
      access.supabase.from("scholarships")
        .select("id,student_id,fee_id,percentage,amount_gnf,status,valid_from,valid_to")
        .eq("id", id).eq("school_id", access.school.id).maybeSingle(),
      access.supabase.from("fees")
        .select("id,classe_id,montant_gnf")
        .eq("id", body.fee_id).eq("school_id", access.school.id).maybeSingle(),
    ]);
  if (scholarshipError || feeError) {
    return NextResponse.json({ error: "verification_impossible" }, { status: 500 });
  }
  if (!scholarship || !fee || !scholarship.student_id) {
    return NextResponse.json({ error: "avantage_ou_frais_introuvable" }, { status: 404 });
  }
  if (scholarship.fee_id && scholarship.fee_id !== body.fee_id) {
    return NextResponse.json({ error: "avantage_autre_frais" }, { status: 409 });
  }
  const today = new Date().toISOString().slice(0, 10);
  if (
    !isScholarshipApplicable({
      status: scholarship.status as ScholarshipStatus,
      validFrom: scholarship.valid_from as string | null,
      validTo: scholarship.valid_to as string | null,
      onDate: today,
    })
  ) {
    return NextResponse.json({ error: "avantage_non_applicable" }, { status: 409 });
  }

  const amounts = scholarshipAmountForFee({
    feeAmountGnf: fee.montant_gnf as number,
    percentage: scholarship.percentage as number | null,
    amountGnf: scholarship.amount_gnf as number | null,
  });

  const { data, error } = await access.supabase
    .from("scholarship_applications")
    .insert({
      school_id: access.school.id,
      scholarship_id: id,
      student_id: scholarship.student_id,
      fee_id: body.fee_id,
      initial_amount_gnf: amounts.initial_gnf,
      advantage_amount_gnf: amounts.advantage_gnf,
      remaining_amount_gnf: amounts.remaining_gnf,
      applied_by: access.userId,
    })
    .select("id,scholarship_id,student_id,fee_id,initial_amount_gnf,advantage_amount_gnf,remaining_amount_gnf,applied_at")
    .single();
  if (error) {
    const status = error.code === "23505" ? 409 : 500;
    return NextResponse.json(
      { error: status === 409 ? "avantage_deja_applique" : "application_avantage_impossible" },
      { status }
    );
  }

  const response = NextResponse.json({ application: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
