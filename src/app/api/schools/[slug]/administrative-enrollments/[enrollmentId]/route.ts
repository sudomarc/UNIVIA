import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Context = { params: Promise<{ slug: string; enrollmentId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug, enrollmentId } = await context.params;
  if (!UUID.test(enrollmentId)) return NextResponse.json({ error: "inscription_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_read")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const { data, error } = await access.supabase.from("administrative_enrollments")
    .select("id,student_id,program_id,academic_year_id,curriculum_version_id,enrollment_number,status,enrolled_at,validated_at,validated_by,notes,created_at")
    .eq("id", enrollmentId).eq("school_id", access.school.id).maybeSingle();
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "inscription_introuvable" }, { status: 404 });

  const response = NextResponse.json({ administrative_enrollment: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, enrollmentId } = await context.params;
  if (!UUID.test(enrollmentId)) return NextResponse.json({ error: "inscription_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:admin-enrollments:delete" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { count } = await access.supabase.from("pedagogical_enrollments")
    .select("id", { count: "exact", head: true }).eq("administrative_enrollment_id", enrollmentId);
  if ((count ?? 0) > 0) return NextResponse.json({ error: "inscription_avec_pedagogiques" }, { status: 409 });

  const { error } = await access.supabase.from("administrative_enrollments").delete().eq("id", enrollmentId).eq("school_id", access.school.id);
  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  const response = NextResponse.json({ ok: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
