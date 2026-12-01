import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ slug: string; teacherId: string; activityId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, teacherId, activityId } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!["director", "admin"].includes(access.role)) {
    return NextResponse.json({ error: "permission_validation_requise" }, { status: 403 });
  }
  if (!UUID.test(teacherId) || !UUID.test(activityId)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }

  const rateLimit = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:teacher:activity:validate" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
      (payload as { validated?: unknown }).validated !== true) {
    return NextResponse.json({ error: "validation_requise" }, { status: 400 });
  }

  const supabase = access.supabase;
  const { data: teacher, error: teacherError } = await supabase.from("teachers")
    .select("id").eq("id", teacherId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).maybeSingle();
  if (teacherError) return NextResponse.json({ error: "enseignant_indisponible" }, { status: 500 });
  if (!teacher) return NextResponse.json({ error: "enseignant_introuvable" }, { status: 404 });

  const { data: activity, error: activityError } = await supabase.from("teacher_activities")
    .select("id,teacher_id,activity_date,validated").eq("id", activityId).eq("teacher_id", teacherId)
    .eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).maybeSingle();
  if (activityError) return NextResponse.json({ error: "activite_indisponible" }, { status: 500 });
  if (!activity) return NextResponse.json({ error: "activite_introuvable" }, { status: 404 });
  if (activity.validated) return NextResponse.json({ error: "activite_deja_validee" }, { status: 409 });

  const { data: payroll, error: payrollError } = await supabase.from("teacher_payrolls")
    .select("id").eq("teacher_id", teacherId)
    .eq("month_start", `${activity.activity_date.slice(0, 7)}-01`).maybeSingle();
  if (payrollError) return NextResponse.json({ error: "verification_paie_impossible" }, { status: 500 });
  if (payroll) return NextResponse.json({ error: "paie_deja_finalisee" }, { status: 409 });

  const { data, error } = await supabase.from("teacher_activities").update({
    validated: true, validated_at: new Date().toISOString(), validated_by: access.userId,
    updated_at: new Date().toISOString(),
  }).eq("id", activityId).eq("teacher_id", teacherId).eq("validated", false)
    .select("id,teacher_id,activity_date,subject,classe_id,hours,note,validated,validated_at,created_at").maybeSingle();
  if (error?.code === "23514") return NextResponse.json({ error: "paie_deja_finalisee" }, { status: 409 });
  if (error) return NextResponse.json({ error: "validation_activite_impossible" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "activite_deja_validee" }, { status: 409 });

  const response = NextResponse.json({ activity: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}