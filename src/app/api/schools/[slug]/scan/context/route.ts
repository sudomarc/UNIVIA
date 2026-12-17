import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { isCourseActive, schoolInstant } from "@/lib/time";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";
import { activeAssignedCourseIds } from "@/lib/attendance-agent";

type Context = { params: Promise<{ slug: string }> };

function canScan(role: string): boolean {
  return ["dev", "director", "admin", "registrar", "teacher", "attendance_agent"].includes(role);
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { access } = auth;
  if (!canScan(access.role)) {
    return NextResponse.json({ error: "permission_pointage_requise" }, { status: 403 });
  }
  if (access.role === "teacher" && !access.teacherId) {
    return NextResponse.json({ error: "profil_enseignant_non_associe" }, { status: 409 });
  }
  // attendance_agent does not require teacherId; its scope is the explicit
  // course assignments enforced below (#458), never the whole school.

  // Vérifier l'entitlement pour le module academic
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const { data: schoolSettings } = await access.supabase
    .from("school_settings")
    .select("timezone")
    .eq("school_id", access.school.id)
    .maybeSingle();
  const timezone = schoolSettings?.timezone ?? "Africa/Conakry";
  const now = schoolInstant(new Date(), timezone);
  let coursesQuery = access.supabase.from("courses")
    .select("id,nom,classe_id,salle,jour_semaine,heure_debut,heure_fin,teacher_id")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .eq("jour_semaine", now.jourSemaine)
    .is("archived_at", null)
    .order("heure_debut")
    .limit(500);
  if (access.role === "teacher") coursesQuery = coursesQuery.eq("teacher_id", access.teacherId!);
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
    const assignedCourseIds = activeAssignedCourseIds(assignments ?? [], new Date());
    if (assignedCourseIds.length === 0) {
      const response = NextResponse.json({
        jour: now.jour,
        heure: now.heure,
        fuseau: timezone,
        classes: [],
        cours: [],
      });
      if (access.session) setSessionCookies(response, access.session);
      return response;
    }
    coursesQuery = coursesQuery.in("id", assignedCourseIds);
  }

  const { data: courses, error: coursesError } = await coursesQuery;
  if (coursesError) return NextResponse.json({ error: "cours_indisponibles" }, { status: 500 });

  const courseRows = courses ?? [];
  const classIds = [...new Set(courseRows.map((course) => course.classe_id))];
  const classesResult = classIds.length
    ? await access.supabase.from("classes").select("id,nom")
        .eq("school_id", access.school.id)
        .eq("is_demo", access.school.is_demo)
        .is("archived_at", null)
        .in("id", classIds)
        .order("nom")
    : { data: [], error: null };

  if (classesResult.error) {
    return NextResponse.json({ error: "classes_indisponibles" }, { status: 500 });
  }

  const response = NextResponse.json({
    jour: now.jour,
    heure: now.heure,
    fuseau: timezone,
    classes: classesResult.data ?? [],
    cours: courseRows.map((course) => ({
      id: course.id,
      nom: course.nom,
      classe_id: course.classe_id,
      salle: course.salle,
      heure_debut: course.heure_debut,
      heure_fin: course.heure_fin,
      actif: isCourseActive(course.heure_debut, course.heure_fin, now),
    })),
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
