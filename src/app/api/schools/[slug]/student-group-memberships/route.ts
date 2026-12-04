import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:group-memberships" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const groupId = request.nextUrl.searchParams.get("group_id");
  const studentId = request.nextUrl.searchParams.get("student_id");
  if ((groupId && !UUID_PATTERN.test(groupId)) || (studentId && !UUID_PATTERN.test(studentId))) {
    return tenantJson(access, { error: "parametre_invalide" }, { status: 400 });
  }

  let query = access.supabase.from("student_group_memberships")
    .select("id,group_id,student_id,administrative_enrollment_id,joined_at,left_at,created_at")
    .eq("school_id", access.school.id);
  if (groupId) query = query.eq("group_id", groupId);
  if (studentId) query = query.eq("student_id", studentId);
  query = query.order("joined_at", { ascending: false });

  const { data, error } = await query;
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  return tenantJson(access, { student_group_memberships: data ?? [] });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:group-memberships:create" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const groupId = typeof body.group_id === "string" ? body.group_id : "";
  const studentId = typeof body.student_id === "string" ? body.student_id : "";
  const enrollmentId = body.administrative_enrollment_id === undefined || body.administrative_enrollment_id === ""
    ? null : body.administrative_enrollment_id;

  if (!UUID_PATTERN.test(groupId) || !UUID_PATTERN.test(studentId) ||
      (enrollmentId !== null && (typeof enrollmentId !== "string" || !UUID_PATTERN.test(enrollmentId)))) {
    return tenantJson(access, { error: "champs_invalides" }, { status: 400 });
  }

  const [{ data: group, error: groupError }, { data: student, error: studentError }] = await Promise.all([
    access.supabase.from("student_groups").select("id,program_id,academic_year_id").eq("id", groupId).eq("school_id", access.school.id).maybeSingle(),
    access.supabase.from("students").select("id").eq("id", studentId).eq("school_id", access.school.id).maybeSingle(),
  ]);
  if (groupError || studentError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!group || !student) return tenantJson(access, { error: "ressource_introuvable" }, { status: 404 });

  if (enrollmentId) {
    const { data: enrollment, error } = await access.supabase.from("administrative_enrollments")
      .select("id,student_id,program_id,academic_year_id")
      .eq("id", enrollmentId).eq("school_id", access.school.id).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!enrollment || enrollment.student_id !== studentId ||
        enrollment.program_id !== group.program_id || enrollment.academic_year_id !== group.academic_year_id) {
      return tenantJson(access, { error: "inscription_incompatible" }, { status: 422 });
    }
  }

  const { data, error } = await access.supabase.from("student_group_memberships").insert({
    school_id: access.school.id,
    group_id: groupId,
    student_id: studentId,
    administrative_enrollment_id: enrollmentId,
  }).select("id,group_id,student_id,administrative_enrollment_id,joined_at,left_at,created_at").single();

  if (error) {
    return tenantJson(access, {
      error: error.code === "23505" ? "etudiant_deja_affecte" : "creation_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }
  return tenantJson(access, { student_group_membership: data }, { status: 201 });
}
