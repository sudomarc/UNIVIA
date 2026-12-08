import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "admissions_read")) {
    return NextResponse.json({ error: "permission_admissions_requise" }, { status: 403 });
  }

  // Vérifier l'entitlement pour le module admissions
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "admissions");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:admissions:applications" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const status = params.get("status");
  const programId = params.get("program_id");
  const candidateEmail = params.get("candidate_email");
  const page = Math.max(1, Number(params.get("page") ?? 1));
  const perPage = Math.max(1, Math.min(50, Number(params.get("perPage") ?? 20)));

  const supabase = access.supabase;
  let query = supabase.from("applications")
    .select(`
      id, reference, status, form_data, submitted_at, reviewed_at, decided_at,
      candidate_id,
      admission_program_id,
      candidates!inner(id, email, full_name, phone),
      admission_programs!inner(
        id, program_id,
        programs!inner(id, name, code, degree_type),
        academic_years!inner(id, label)
      )
    `)
    .eq("school_id", access.school.id)
    .order("created_at", { ascending: false })
    .range((page - 1) * perPage, page * perPage - 1);

  if (status) query = query.eq("status", status);
  if (programId && UUID.test(programId)) query = query.eq("admission_program_id", programId);
  if (candidateEmail) query = query.ilike("candidates.email", `%${candidateEmail}%`);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  interface ApplicationListItem {
  id: string;
  reference: string;
  status: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  decided_at: string | null;
  candidates: { id: string; email: string; full_name: string; phone: string | null }[] | null;
  admission_programs: { programs: { id: string; name: string; code: string }[]; academic_years: { id: string; label: string }[] }[] | null;
}

const applications = (data ?? []).map((app: ApplicationListItem) => ({
    id: app.id,
    reference: app.reference,
    status: app.status,
    submitted_at: app.submitted_at,
    reviewed_at: app.reviewed_at,
    decided_at: app.decided_at,
    candidate: app.candidates?.[0]
      ? { id: app.candidates[0].id, email: app.candidates[0].email, full_name: app.candidates[0].full_name, phone: app.candidates[0].phone }
      : null,
    program: app.admission_programs?.[0]?.programs?.[0]
      ? { id: app.admission_programs[0].programs[0].id, name: app.admission_programs[0].programs[0].name, code: app.admission_programs[0].programs[0].code }
      : null,
    academic_year: app.admission_programs?.[0]?.academic_years?.[0]
      ? { id: app.admission_programs[0].academic_years[0].id, label: app.admission_programs[0].academic_years[0].label }
      : null,
  }));

  const response = NextResponse.json({ applications, page, perPage, total: count ?? 0 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}