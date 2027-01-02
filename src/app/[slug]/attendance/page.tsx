import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import AttendanceWorkspace from "@/components/schools/AttendanceWorkspace";
import SchoolShell from "@/components/schools/SchoolShell";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { schoolInstant } from "@/lib/time";
import { activeAssignedCourseIds } from "@/lib/attendance-agent";

export const metadata = { title: "Présences — UNIVIA" };

export default async function SchoolAttendancePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const jar = await cookies();
  const result = await resolveSchoolAccess(
    jar.get(SESSION_COOKIE)?.value,
    slug,
    jar.get(REFRESH_COOKIE)?.value
  );

  if (!result.ok) {
    if (result.status === 401) redirect("/login");
    if (result.status === 404) notFound();
    redirect(`/${slug}/dashboard`);
  }

  const { access } = result;
  const canManageAcademics = roleCanAccess(access.role, "academic_write");
  const isTeacher = roleCanAccess(access.role, "teacher_workspace");
  // Agent de pointage (attendance_scan) : Présences est son écran de
  // travail, limité ci-dessous à ses cours affectés — jamais toute
  // l'école, jamais les frais (/school-life le redirige).
  const isAttendanceAgent = access.role === "attendance_agent";
  if (!canManageAcademics && !isTeacher && !isAttendanceAgent) {
    redirect(`/${slug}/dashboard`);
  }
  if (access.role === "teacher" && !access.teacherId) redirect(`/${slug}/school-life`);

  let assignedCourseIds: string[] | null = null;
  if (isAttendanceAgent) {
    const { data: assignments, error: assignmentsError } = await access.supabase
      .from("attendance_agent_assignments")
      .select("course_id,valid_from,valid_until,revoked_at")
      .eq("school_id", access.school.id)
      .eq("agent_user_id", access.userId)
      .is("revoked_at", null);
    if (assignmentsError) {
      throw new Error("Impossible de charger vos affectations de pointage.");
    }
    assignedCourseIds = activeAssignedCourseIds(assignments ?? [], new Date());
  }

  let coursesQuery = access.supabase.from("courses")
    .select("id,nom,classe_id,jour_semaine,heure_debut,heure_fin,teacher_id")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .order("jour_semaine")
    .order("heure_debut");
  if (access.role === "teacher") coursesQuery = coursesQuery.eq("teacher_id", access.teacherId!);
  if (assignedCourseIds !== null) {
    // Fail-closed : aucune affectation active = aucun cours, aucun élève.
    coursesQuery = coursesQuery.in(
      "id",
      assignedCourseIds.length ? assignedCourseIds : ["00000000-0000-0000-0000-000000000000"]
    );
  }

  const coursesResult = await coursesQuery;
  if (coursesResult.error) {
    throw new Error("Impossible de charger les données de présence de cet établissement.");
  }
  const scopedClassIds =
    assignedCourseIds !== null
      ? [...new Set((coursesResult.data ?? []).map((course) => course.classe_id))]
      : null;
  let studentsQuery = access.supabase.from("students")
    .select("id,nom,prenom,code_qr,classe_id")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .order("nom")
    .limit(100);
  if (scopedClassIds !== null) {
    studentsQuery = studentsQuery.in(
      "classe_id",
      scopedClassIds.length ? scopedClassIds : ["00000000-0000-0000-0000-000000000000"]
    );
  }
  const studentsResult = await studentsQuery;
  if (studentsResult.error) {
    throw new Error("Impossible de charger les données de présence de cet établissement.");
  }

  return (
    <SchoolShell schoolName={access.school.name} slug={slug} role={access.role} email={access.email}>
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <p className={styles.eyebrow}>SUIVI QUOTIDIEN</p>
            <h1 className={styles.title}>Présences</h1>
            <p className={styles.lead}>Consultez l&apos;historique et saisissez les présences dans le périmètre autorisé de {access.school.name}.</p>
          </div>
          <span className={styles.context}>{access.school.name}</span>
        </header>
        {access.school.is_demo ? (
          <div className={styles.demoNotice}>Environnement de démonstration : les opérations affichées sont des données de test.</div>
        ) : null}
        <AttendanceWorkspace
          slug={slug}
          today={schoolInstant().jour}
          students={(studentsResult.data ?? []).map((student) => ({
            id: student.id,
            nom: student.nom,
            prenom: student.prenom,
            classe_id: student.classe_id,
            code_qr: student.code_qr,
          }))}
          courses={(coursesResult.data ?? []).map((course) => ({
            id: course.id,
            nom: course.nom,
            classe_id: course.classe_id,
            jour_semaine: course.jour_semaine,
            heure_debut: course.heure_debut,
            heure_fin: course.heure_fin,
          }))}
        />
      </div>
    </SchoolShell>
  );
}
