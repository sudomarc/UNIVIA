import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { parseScholarshipDecision } from "@/lib/scholarship";

/**
 * Bourses, réductions, exonérations (#314).
 * POST : décision du rôle director UNIQUEMENT (admin/accountant/registrar/
 *        teacher refusés côté serveur et RLS), datée, attribuée, motivée.
 * GET  : décisions lisibles par director et comptabilité (application).
 */

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function authorize(request: NextRequest, context: Context, roles: string[]) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return { ok: false as const, response: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  }
  if (!roles.includes(auth.access.role)) {
    return { ok: false as const, response: NextResponse.json({ error: "permission_direction_requise" }, { status: 403 }) };
  }
  return { ok: true as const, access: auth.access };
}

export async function GET(request: NextRequest, context: Context) {
  const auth = await authorize(request, context, ["director", "accountant"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const baseFields =
    "id,student_id,kind,type,percentage,amount_gnf,fee_id,program_id,academic_year_id,valid_from,valid_to,funder,status,reason,decided_by,decided_at,revoked_by,revoked_at,created_at";
  let { data, error } = await access.supabase
    .from("scholarships")
    .select(`${baseFields},revision,supersedes_id,superseded_by_id,modification_reason`)
    .eq("school_id", access.school.id)
    .order("created_at", { ascending: false });
  if (error && (error as { code?: string }).code === "42703") {
    // Migration des révisions non appliquée : liste historique inchangée.
    const legacy = await access.supabase
      .from("scholarships")
      .select(baseFields)
      .eq("school_id", access.school.id)
      .order("created_at", { ascending: false });
    data = legacy.data as typeof data;
    error = legacy.error;
  }
  if (error) {
    const code = (error as { code?: string }).code;
    if (code === "42P01" || code === "PGRST205" || code === "42703") {
      return NextResponse.json(
        { error: "fonctionnalite_non_deployee" },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "avantages_indisponibles" }, { status: 500 });
  }

  const response = NextResponse.json({ scholarships: data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const auth = await authorize(request, context, ["director"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rateLimit = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:scholarships",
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
  const body = payload as Record<string, unknown> & {
    student_id?: unknown;
    fee_id?: unknown;
    program_id?: unknown;
    academic_year_id?: unknown;
  };
  if (typeof body.student_id !== "string" || !UUID.test(body.student_id)) {
    return NextResponse.json({ error: "eleve_invalide" }, { status: 400 });
  }
  for (const field of ["fee_id", "program_id", "academic_year_id"] as const) {
    const value = body[field];
    if (value !== undefined && value !== null &&
        (typeof value !== "string" || !UUID.test(value))) {
      return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
    }
  }
  const parsed = parseScholarshipDecision(body as Parameters<typeof parseScholarshipDecision>[0]);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { decision } = parsed;

  const { data: student, error: studentError } = await access.supabase
    .from("students")
    .select("id")
    .eq("id", body.student_id)
    .eq("school_id", access.school.id)
    .is("archived_at", null)
    .maybeSingle();
  if (studentError) return NextResponse.json({ error: "verification_impossible" }, { status: 500 });
  if (!student) return NextResponse.json({ error: "eleve_invalide" }, { status: 400 });

  // Type historique conservé pour compatibilité des lectures existantes.
  const legacyType =
    decision.percentage === 100 ? "full" : decision.percentage !== null ? "partial" : "fee_specific";

  const { data, error } = await access.supabase
    .from("scholarships")
    .insert({
      school_id: access.school.id,
      student_id: body.student_id,
      kind: decision.kind,
      type: legacyType,
      percentage: decision.percentage,
      amount_gnf: decision.amountGnf,
      fee_id: typeof body.fee_id === "string" ? body.fee_id : null,
      program_id: typeof body.program_id === "string" ? body.program_id : null,
      academic_year_id:
        typeof body.academic_year_id === "string" ? body.academic_year_id : null,
      valid_from: decision.validFrom,
      valid_to: decision.validTo,
      funder: decision.funder,
      status: "active",
      reason: decision.reason,
      issued_by: access.userId,
      decided_by: access.userId,
      decided_at: new Date().toISOString(),
    })
    .select("id,student_id,kind,type,percentage,amount_gnf,status,reason,decided_by,decided_at")
    .single();
  if (error) {
    return NextResponse.json({ error: "decision_avantage_impossible" }, { status: 500 });
  }

  const response = NextResponse.json({ scholarship: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
