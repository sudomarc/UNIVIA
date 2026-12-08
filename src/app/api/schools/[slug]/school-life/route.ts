import { NextResponse, type NextRequest } from "next/server";
import { requestAccessToken } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  const isTeacher = access.role === "teacher";
  if (!isTeacher && !roleCanAccess(access.role, "academic_write")) {
    return NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 });
  }
  if (isTeacher && !access.teacherId) {
    return NextResponse.json({ error: "profil_enseignant_non_associe" }, { status: 409 });
  }

  // Vérifier l'entitlement pour le module academic
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const schoolId = access.school.id;
  const classesQuery = access.supabase.from("classes").select("id,nom,niveau").eq("school_id", schoolId).eq("is_demo", access.school.is_demo).is("archived_at", null).order("nom");
  const coursesQuery = access.supabase.from("courses").select("id,nom,classe_id,jour_semaine,heure_debut,heure_fin,teacher_id").eq("school_id", schoolId).eq("is_demo", access.school.is_demo).is("archived_at", null);
  const studentsQuery = access.supabase.from("students").select("id,nom,prenom,classe_id").eq("school_id", schoolId).eq("is_demo", access.school.is_demo).is("archived_at", null);

  const [classes, courses, students] = await Promise.all([
    classesQuery,
    isTeacher ? coursesQuery.eq("teacher_id", access.teacherId) : coursesQuery,
    studentsQuery,
  ]);
  if (classes.error || courses.error || students.error) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }
  return NextResponse.json({
    school: { id: schoolId, slug: access.school.slug, name: access.school.name },
    classes: classes.data ?? [],
    courses: courses.data ?? [],
    students: students.data ?? [],
  });
}
