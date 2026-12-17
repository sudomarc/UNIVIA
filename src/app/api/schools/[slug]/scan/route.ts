import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { isCourseActive, schoolInstant } from "@/lib/time";
import { selectCourse } from "@/lib/scan";
import { applyRateLimit } from "@/lib/rate-limit";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";
import { activeAssignedCourseIds } from "@/lib/attendance-agent";

type Context = { params: Promise<{ slug: string }> };
type CourseRow = {
  id: string;
  nom: string;
  salle: string | null;
  is_demo: boolean;
  jour_semaine: number;
  heure_debut: string;
  heure_fin: string;
  teacher_id: string | null;
};

const ROLES = new Set(["director", "admin", "registrar", "teacher", "attendance_agent"]);

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { access } = auth;
  if (!ROLES.has(access.role)) {
    return NextResponse.json({ error: "permission_pointage_requise" }, { status: 403 });
  }
  if (access.role === "teacher" && !access.teacherId) {
    return NextResponse.json({ error: "profil_enseignant_non_associe" }, { status: 409 });
  }
  // attendance_agent does not require teacherId; the explicit course
  // assignments are enforced server-side below (#458), including when the
  // client forges course/room parameters.

  // Vérifier l'entitlement pour le module academic (pointage = présence)
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  let assignedCourseIds: string[] | null = null;
  if (access.role === "attendance_agent") {
    const { data: assignments, error: assignmentsError } = await access.supabase
      .from("attendance_agent_assignments")
      .select("course_id,valid_from,valid_until,revoked_at")
      .eq("school_id", access.school.id)
      .eq("agent_user_id", access.userId)
      .is("revoked_at", null);
    if (assignmentsError) {
      return NextResponse.json({ error: "affectations_indisponibles" }, { status: 503 });
    }
    assignedCourseIds = activeAssignedCourseIds(assignments ?? [], new Date());
    if (assignedCourseIds.length === 0) {
      return NextResponse.json({ error: "affectation_pointage_requise" }, { status: 403 });
    }
  }

  const respondJson = (body: unknown, init?: ResponseInit) => {
    const response = NextResponse.json(body, init);
    if (access.session) setSessionCookies(response, access.session);
    return response;
  };

  const rateLimit = applyRateLimit(request, {
    max: 120,
    windowMs: 60_000,
    keyPrefix: "tenant:scan",
  });
  if (!rateLimit.allowed) {
    const retryAfter = Math.max(1, Math.ceil((rateLimit.resetAt - Date.now()) / 1000));
    return respondJson(
      { error: "trop_de_requetes", retryAfter },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return respondJson({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return respondJson({ error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as {
    code_qr?: unknown;
    salle?: unknown;
    cours?: unknown;
    preview?: unknown;
  };
  if (typeof body.code_qr !== "string" || !body.code_qr.trim()) {
    return respondJson({ error: "code_qr_requis" }, { status: 400 });
  }
  if (
    body.code_qr.trim().length > 64 ||
    (body.salle !== undefined && body.salle !== null && typeof body.salle !== "string") ||
    (body.cours !== undefined && body.cours !== null && typeof body.cours !== "string") ||
    (body.preview !== undefined && typeof body.preview !== "boolean") ||
    (typeof body.salle === "string" && body.salle.trim().length > 128) ||
    (typeof body.cours === "string" && body.cours.trim().length > 64)
  ) {
    return respondJson({ error: "corps_invalide" }, { status: 400 });
  }

  const codeQr = body.code_qr.trim();
  const journalScan = async (outcome: string, reason: string, studentId: string | null = null) => {
    await access.supabase.rpc("log_student_qr_scan", {
      p_school_id: access.school.id,
      p_token: codeQr,
      p_outcome: outcome,
      p_reason: reason,
      p_source: "pwa",
      p_student_id: studentId,
    });
  };
  const salle = typeof body.salle === "string" ? body.salle.trim() || undefined : undefined;
  const cours = typeof body.cours === "string" ? body.cours.trim() || undefined : undefined;
  const now = schoolInstant();

  const { data: student, error: studentError } = await access.supabase
    .from("students")
    .select("id,nom,classe_id,is_demo")
    .eq("code_qr", codeQr)
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .maybeSingle();

  if (studentError) return respondJson({ error: "erreur_base" }, { status: 500 });
  if (!student) {
    const { data: revoked } = await access.supabase.rpc("is_student_qr_revoked", {
      p_school_id: access.school.id,
      p_token: codeQr,
    });
    await journalScan(revoked ? "revoked" : "invalid", revoked ? "qr_revoque" : "qr_inconnu");
    return respondJson({ error: revoked ? "qr_revoque" : "qr_invalide" }, { status: revoked ? 410 : 404 });
  }

  await journalScan("valid", "qr_verifie", student.id);

  const { data: studentClass, error: classError } = await access.supabase
    .from("classes")
    .select("nom")
    .eq("id", student.classe_id)
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .maybeSingle();
  if (classError) return respondJson({ error: "erreur_base" }, { status: 500 });
  if (!studentClass) return respondJson({ error: "qr_invalide" }, { status: 404 });

  let coursesQuery = access.supabase.from("courses")
    .select("id,nom,salle,is_demo,jour_semaine,heure_debut,heure_fin,teacher_id")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .eq("classe_id", student.classe_id)
    .eq("jour_semaine", now.jourSemaine)
    .is("archived_at", null);
  if (access.role === "teacher") coursesQuery = coursesQuery.eq("teacher_id", access.teacherId!);
  if (assignedCourseIds) coursesQuery = coursesQuery.in("id", assignedCourseIds);

  const { data: courses, error: coursesError } = await coursesQuery;
  if (coursesError) return respondJson({ error: "erreur_base" }, { status: 500 });

  const activeCourses = ((courses ?? []) as CourseRow[]).filter((course) =>
    isCourseActive(course.heure_debut, course.heure_fin, now)
  );
  if (activeCourses.length === 0) {
    return respondJson({
      error: "pas_de_cours",
      jour: now.jour,
      heure: now.heure,
      eleve: student.nom,
      classe: studentClass.nom,
    }, { status: 404 });
  }

  const selection = selectCourse(activeCourses, { salle, cours });
  if (!selection.ok) {
    if (selection.error === "cours_ambigu") {
      return respondJson({
        error: selection.error,
        eleve: student.nom,
        classe: studentClass.nom,
        candidates: selection.candidates.map((candidate) => ({
          id: candidate.id,
          nom: candidate.nom,
          salle: candidate.salle,
          heure_debut: candidate.heure_debut,
          heure_fin: candidate.heure_fin,
        })),
      }, { status: 409 });
    }
    return respondJson({
      error: selection.error,
      salle: (selection as { salle?: string }).salle,
      cours: (selection as { cours?: string }).cours,
      eleve: student.nom,
      classe: studentClass.nom,
    }, { status: 409 });
  }

  const course = selection.course;
  if (body.preview === true) {
    return respondJson({
      ok: true,
      preview: true,
      eleve: student.nom,
      classe: studentClass.nom,
      cours: course.nom,
      cours_id: course.id,
    });
  }

  const { data: attendance, error: insertError } = await access.supabase
    .from("attendance")
    .insert({
      school_id: access.school.id,
      student_id: student.id,
      course_id: course.id,
      updated_by: access.userId,
      source: "scan",
    })
    .select("id,scanned_at")
    .single();

  if (insertError) {
    if (insertError.code === "23505") {
      return respondJson({
        error: "doublon",
        course: course.nom,
        cours: course.nom,
        cours_id: course.id,
        eleve: student.nom,
        classe: studentClass.nom,
        jour: now.jour,
      }, { status: 409 });
    }
    return respondJson({ error: "erreur_base" }, { status: 500 });
  }

  return respondJson({
    ok: true,
    eleve: student.nom,
    classe: studentClass.nom,
    cours: course.nom,
    cours_id: course.id,
    presence: attendance,
    jour_local: now.jour,
  }, { status: 201 });
}
