import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import {
  canEnterGrades,
  componentMatchesAssignments,
  type GradeComponentOption,
  type GradeGridRow,
  type TeacherAssignmentTarget,
} from "@/lib/grade-entry";
import type { GradeState } from "@/lib/grade-lifecycle";
import SchoolShell from "@/components/schools/SchoolShell";
import GradeEntryGrid, {
  type GradeGridComponent,
} from "@/components/schools/GradeEntryGrid";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Saisie des notes — UNIVIA" };

/**
 * Grille de saisie des notes (#185) : évaluations actives du tenant et
 * étudiants inscrits sur leur UE. Un enseignant ne voit que les
 * évaluations de ses affectations actives couvrant la date ; l'API
 * `student-grades` revérifie tout côté serveur à chaque saisie.
 * Hors navigation en mode pilote (module post-pilote gelé).
 */
export default async function SchoolGradesPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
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
  if (!canEnterGrades(access.role)) redirect(`/${slug}/dashboard`);
  const schoolId = access.school.id;

  const shell = (children: React.ReactNode) => (
    <SchoolShell
      schoolName={access.school.name}
      slug={slug}
      role={access.role}
      email={access.email}
    >
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <p className={styles.eyebrow}>GESTION ACADÉMIQUE</p>
            <h1 className={styles.title}>Saisie des notes</h1>
            <p className={styles.lead}>
              Brouillon et soumission restent séparés de la validation
              Scolarité/Direction.
            </p>
          </div>
          <span className={styles.context}>{access.school.name}</span>
        </header>
        {children}
      </div>
    </SchoolShell>
  );

  if (access.role === "teacher" && !access.teacherId) {
    return shell(
      <div className={styles.notice}>
        Votre compte n’est pas encore associé à une fiche enseignant. Aucune
        évaluation ni aucun dossier d’élève n’est affiché tant que cette
        association n’est pas faite par la direction.
      </div>
    );
  }

  const componentsResult = await access.supabase
    .from("assessment_components")
    .select("id,code,label,assessment_type,max_score,ue_id,ec_id,is_active")
    .eq("school_id", schoolId)
    .eq("is_active", true)
    .order("code")
    .limit(100);
  if (componentsResult.error) {
    return shell(
      <GradeEntryGrid slug={slug} role={access.role} components={[]} unavailable />
    );
  }

  type ComponentRow = {
    id: string;
    code: string;
    label: string;
    assessment_type: string;
    max_score: number | string;
    ue_id: string | null;
    ec_id: string | null;
  };
  const componentRows = (componentsResult.data ?? []) as ComponentRow[];

  // EC → UE parente, pour rattacher l'évaluation à sa grille d'étudiants.
  const ecIds = [...new Set(componentRows.map((row) => row.ec_id).filter(Boolean))] as string[];
  const ecsResult = ecIds.length
    ? await access.supabase.from("ecs").select("id,ue_id,code,name").in("id", ecIds)
    : { data: [], error: null };
  if (ecsResult.error) throw new Error("Impossible de charger les EC des évaluations.");
  const ecById = new Map(
    ((ecsResult.data ?? []) as { id: string; ue_id: string; code: string; name: string }[]).map(
      (ec) => [ec.id, ec]
    )
  );

  const ueIds = [
    ...new Set(
      componentRows
        .map((row) => row.ue_id ?? (row.ec_id ? ecById.get(row.ec_id)?.ue_id : null))
        .filter(Boolean)
    ),
  ] as string[];
  const uesResult = ueIds.length
    ? await access.supabase.from("ues").select("id,code,name").in("id", ueIds)
    : { data: [], error: null };
  if (uesResult.error) throw new Error("Impossible de charger les UE des évaluations.");
  const ueById = new Map(
    ((uesResult.data ?? []) as { id: string; code: string; name: string }[]).map((ue) => [
      ue.id,
      ue,
    ])
  );

  let options: GradeComponentOption[] = componentRows.map((row) => {
    const ueId = row.ue_id ?? (row.ec_id ? (ecById.get(row.ec_id)?.ue_id ?? null) : null);
    const ue = ueId ? ueById.get(ueId) : undefined;
    const ec = row.ec_id ? ecById.get(row.ec_id) : undefined;
    return {
      id: row.id,
      code: row.code,
      label: row.label,
      assessmentType: row.assessment_type,
      maxScore: Number(row.max_score),
      ueId,
      ecId: row.ec_id,
      ueLabel: ec
        ? `${ec.code} ${ec.name}`
        : ue
          ? `${ue.code} ${ue.name}`
          : "UE non rattachée",
    };
  });

  if (access.role === "teacher") {
    let assignmentsResult = await access.supabase
      .from("teaching_assignments")
      .select("ue_id,ec_id,is_active,starts_on,ends_on,closed_at")
      .eq("school_id", schoolId)
      .eq("teacher_id", access.teacherId)
      .eq("is_active", true);
    if (
      assignmentsResult.error &&
      (assignmentsResult.error.code === "42703" ||
        assignmentsResult.error.code === "PGRST204")
    ) {
      // Migration des périodes non appliquée : affectations sans période.
      const legacy = await access.supabase
        .from("teaching_assignments")
        .select("ue_id,ec_id,is_active")
        .eq("school_id", schoolId)
        .eq("teacher_id", access.teacherId)
        .eq("is_active", true);
      assignmentsResult = {
        data: (legacy.data ?? []).map((row: Record<string, unknown>) => ({
          ...row,
          starts_on: null,
          ends_on: null,
          closed_at: null,
        })),
        error: legacy.error,
      } as unknown as typeof assignmentsResult;
    }
    if (assignmentsResult.error) {
      throw new Error("Impossible de charger vos affectations.");
    }
    const assignments = (assignmentsResult.data ?? []) as TeacherAssignmentTarget[];
    const today = new Date().toISOString().slice(0, 10);
    options = options.filter((option) =>
      componentMatchesAssignments(option, assignments, today)
    );
  }

  // Étudiants inscrits validés du tenant, puis leurs inscriptions
  // pédagogiques sur les UE des évaluations visibles.
  const adminResult = await access.supabase
    .from("administrative_enrollments")
    .select("id,student_id")
    .eq("school_id", schoolId)
    .in("status", ["validated", "active"])
    .limit(1000);
  if (adminResult.error) {
    return shell(
      <GradeEntryGrid slug={slug} role={access.role} components={[]} unavailable />
    );
  }
  const adminEnrollments = (adminResult.data ?? []) as {
    id: string;
    student_id: string;
  }[];
  const studentByAdminId = new Map(
    adminEnrollments.map((row) => [row.id, row.student_id])
  );

  const visibleUeIds = [...new Set(options.map((option) => option.ueId).filter(Boolean))] as string[];
  const pedagogicalResult =
    adminEnrollments.length && visibleUeIds.length
      ? await access.supabase
          .from("pedagogical_enrollments")
          .select("id,administrative_enrollment_id,ue_id")
          .in(
            "administrative_enrollment_id",
            adminEnrollments.map((row) => row.id)
          )
          .in("ue_id", visibleUeIds)
          .limit(2000)
      : { data: [], error: null };
  if (pedagogicalResult.error) {
    throw new Error("Impossible de charger les inscriptions pédagogiques.");
  }
  const pedagogical = (pedagogicalResult.data ?? []) as {
    id: string;
    administrative_enrollment_id: string;
    ue_id: string;
  }[];

  const studentIds = [
    ...new Set(
      pedagogical
        .map((row) => studentByAdminId.get(row.administrative_enrollment_id))
        .filter(Boolean)
    ),
  ] as string[];
  const studentsResult = studentIds.length
    ? await access.supabase
        .from("students")
        .select("id,nom,prenom")
        .eq("school_id", schoolId)
        .in("id", studentIds)
    : { data: [], error: null };
  if (studentsResult.error) throw new Error("Impossible de charger les étudiants.");
  const nameById = new Map(
    ((studentsResult.data ?? []) as { id: string; nom: string; prenom: string | null }[]).map(
      (student) => [student.id, [student.prenom, student.nom].filter(Boolean).join(" ")]
    )
  );

  // Dernière révision de chaque note des évaluations visibles.
  const componentIds = options.map((option) => option.id);
  let gradesResult = componentIds.length
    ? await access.supabase
        .from("student_assessment_grades")
        .select(
          "assessment_component_id,pedagogical_enrollment_id,score,status,revision,grade_state"
        )
        .eq("school_id", schoolId)
        .in("assessment_component_id", componentIds)
        .order("revision", { ascending: false })
        .limit(2000)
    : { data: [], error: null };
  if (
    gradesResult.error &&
    (gradesResult.error.code === "42703" || gradesResult.error.code === "PGRST204")
  ) {
    // Migration des états de note non appliquée : notes présentes seules.
    const legacy = await access.supabase
      .from("student_assessment_grades")
      .select("assessment_component_id,pedagogical_enrollment_id,score,status,revision")
      .eq("school_id", schoolId)
      .in("assessment_component_id", componentIds)
      .order("revision", { ascending: false })
      .limit(2000);
    gradesResult = {
      data: (legacy.data ?? []).map((row: Record<string, unknown>) => ({
        ...row,
        grade_state: "present",
      })),
      error: legacy.error,
    } as unknown as typeof gradesResult;
  }
  if (gradesResult.error) {
    return shell(
      <GradeEntryGrid slug={slug} role={access.role} components={[]} unavailable />
    );
  }
  type GradeRow = {
    assessment_component_id: string;
    pedagogical_enrollment_id: string;
    score: number | string | null;
    status: string;
    revision: number;
    grade_state: GradeState;
  };
  const latestGrade = new Map<string, GradeRow>();
  for (const row of (gradesResult.data ?? []) as GradeRow[]) {
    const key = `${row.assessment_component_id}:${row.pedagogical_enrollment_id}`;
    if (!latestGrade.has(key)) latestGrade.set(key, row);
  }

  const components: GradeGridComponent[] = options.map((option) => {
    const rows: GradeGridRow[] = pedagogical
      .filter((row) => row.ue_id === option.ueId)
      .map((row) => {
        const studentId = studentByAdminId.get(row.administrative_enrollment_id);
        const grade = latestGrade.get(`${option.id}:${row.id}`);
        return {
          enrollmentId: row.id,
          studentName: (studentId && nameById.get(studentId)) || "Étudiant introuvable",
          existing: grade
            ? {
                score: grade.score === null ? null : Number(grade.score),
                gradeState: grade.grade_state ?? "present",
                status: grade.status,
                revision: grade.revision,
              }
            : null,
        };
      })
      .sort((a, b) => a.studentName.localeCompare(b.studentName, "fr"));
    return { ...option, rows };
  });

  return shell(
    <GradeEntryGrid
      slug={slug}
      role={access.role}
      components={components}
      unavailable={false}
    />
  );
}
