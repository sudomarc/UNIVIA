import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PED_STATUS = new Set(["enrolled", "validated", "failed", "waived", "deferred"]);

type Context = { params: Promise<{ slug: string; enrollmentId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug, enrollmentId } = await context.params;
  if (!UUID.test(enrollmentId)) return NextResponse.json({ error: "inscription_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_read")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const { data, error } = await access.supabase.from("pedagogical_enrollments")
    .select("id,administrative_enrollment_id,ue_id,semester_id,status,enrolled_at,validated_at,grade,credits_earned,teacher_validator_id,created_at")
    .eq("id", enrollmentId).maybeSingle();
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "inscription_introuvable" }, { status: 404 });

  const response = NextResponse.json({ pedagogical_enrollment: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, enrollmentId } = await context.params;
  if (!UUID.test(enrollmentId)) return NextResponse.json({ error: "inscription_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:ped-enrollments:patch" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  const body = payload as Record<string, unknown>;

  const { data: current, error: curErr } = await access.supabase.from("pedagogical_enrollments")
    .select("id,status").eq("id", enrollmentId).maybeSingle();
  if (curErr) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!current) return NextResponse.json({ error: "inscription_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};
  if (body.status !== undefined) {
    if (typeof body.status !== "string" || !PED_STATUS.has(body.status)) return NextResponse.json({ error: "statut_invalide" }, { status: 400 });
    changes.status = body.status;
    if (body.status === "validated") changes.validated_at = new Date().toISOString();
  }
  if (body.grade !== undefined) {
    if (body.grade === null || body.grade === "") changes.grade = null;
    else if (typeof body.grade === "number") changes.grade = body.grade;
    else return NextResponse.json({ error: "note_invalide" }, { status: 400 });
  }
  if (body.credits_earned !== undefined) {
    if (body.credits_earned === null || body.credits_earned === "") changes.credits_earned = null;
    else {
      const n = Number(body.credits_earned);
      if (!Number.isInteger(n) || n < 0) return NextResponse.json({ error: "credits_invalide" }, { status: 400 });
      changes.credits_earned = n;
    }
  }
  if (body.teacher_validator_id !== undefined) {
    if (body.teacher_validator_id === null || body.teacher_validator_id === "") changes.teacher_validator_id = null;
    else if (typeof body.teacher_validator_id === "string" && UUID.test(body.teacher_validator_id)) changes.teacher_validator_id = body.teacher_validator_id;
    else return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });
  }
  if (Object.keys(changes).length === 0) return NextResponse.json({ error: "aucune_modification" }, { status: 400 });

  const { data, error } = await access.supabase.from("pedagogical_enrollments").update(changes).eq("id", enrollmentId)
    .select("id,administrative_enrollment_id,ue_id,semester_id,status,enrolled_at,validated_at,grade,credits_earned,teacher_validator_id,created_at").single();
  if (error) return NextResponse.json({ error: "modification_impossible" }, { status: 500 });

  const response = NextResponse.json({ pedagogical_enrollment: data });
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

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:ped-enrollments:delete" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { error } = await access.supabase.from("pedagogical_enrollments").delete().eq("id", enrollmentId);
  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  const response = NextResponse.json({ ok: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
