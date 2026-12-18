import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import {
  buildScolariteQueues,
  canAccessScolariteWorkspace,
  totalPendingTasks,
  type ScolariteCounts,
  type ScolariteTaskItem,
  type ScolariteTaskKind,
} from "@/lib/scolarite-workspace";
import SchoolShell from "@/components/schools/SchoolShell";
import ScolariteTreatment from "@/components/schools/ScolariteTreatment";
import ProgressionCohort from "@/components/schools/ProgressionCohort";
import type { ProgressionCohortRow } from "@/lib/progression-cohort";
import type { ProgressionOutcome, ProgressionRule } from "@/lib/progression";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Scolarité — UNIVIA" };

/**
 * Espace Scolarité (#201) : files de tâches académiques du tenant.
 * Saisie, validation et publication restent séparées ; chaque file
 * renvoie au parcours serveur réel, aucun écran simulé.
 */
export default async function SchoolScolaritePage({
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
  if (!roleCanAccess(access.role, "academic_read") || !canAccessScolariteWorkspace(access.role)) {
    redirect(`/${slug}/dashboard`);
  }

  const schoolId = access.school.id;
  const count = async (table: string, statuses: readonly string[]): Promise<number> => {
    const { count: total, error } = await access.supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .in("status", [...statuses]);
    return error ? 0 : (total ?? 0);
  };

  const counts: ScolariteCounts = {
    enrollments_draft: await count("administrative_enrollments", ["draft"]),
    enrollments_pending: await count("administrative_enrollments", ["pending"]),
    grades_submitted: await count("student_assessment_grades", ["submitted"]),
    results_calculated: await count("student_results", ["calculated"]),
    results_validated: await count("student_results", ["validated"]),
    applications_submitted: await count("applications", ["submitted", "under_review"]),
    applications_additional_docs: await count("applications", ["additional_docs_requested"]),
  };
  const queues = buildScolariteQueues(counts);

  // Écrans de traitement (#201) : tâches réelles du tenant, actions via
  // les API existantes. Une file dont la table n'est pas déployée est
  // signalée comme telle, jamais simulée.
  const [enrollmentRows, gradeRows, resultRows] = await Promise.all([
    access.supabase
      .from("administrative_enrollments")
      .select("id,student_id,enrollment_number,status,created_at")
      .eq("school_id", schoolId)
      .in("status", ["draft", "pending"])
      .order("created_at", { ascending: true })
      .limit(50),
    access.supabase
      .from("student_assessment_grades")
      .select("id,student_id,score,status,created_at")
      .eq("school_id", schoolId)
      .eq("status", "submitted")
      .order("created_at", { ascending: true })
      .limit(50),
    access.supabase
      .from("student_results")
      .select("id,student_id,status,average,decision,created_at")
      .eq("school_id", schoolId)
      .in("status", ["calculated", "validated"])
      .order("created_at", { ascending: true })
      .limit(50),
  ]);
  const unavailableKinds: ScolariteTaskKind[] = [];
  if (enrollmentRows.error) unavailableKinds.push("enrollment");
  if (gradeRows.error) unavailableKinds.push("grade");
  if (resultRows.error) unavailableKinds.push("result");

  type EnrollmentRow = {
    id: string;
    student_id: string;
    enrollment_number: string | null;
    status: string;
  };
  type GradeRow = { id: string; student_id: string; score: number | string | null; status: string };
  type ResultRow = {
    id: string;
    student_id: string;
    status: string;
    average: number | string | null;
    decision: string | null;
  };
  const enrollments = (enrollmentRows.data ?? []) as EnrollmentRow[];
  const grades = (gradeRows.data ?? []) as GradeRow[];
  const results = (resultRows.data ?? []) as ResultRow[];
  const studentIds = [
    ...new Set([
      ...enrollments.map((row) => row.student_id),
      ...grades.map((row) => row.student_id),
      ...results.map((row) => row.student_id),
    ]),
  ];
  const studentNames = studentIds.length
    ? await access.supabase
        .from("students")
        .select("id,nom,prenom")
        .eq("school_id", schoolId)
        .in("id", studentIds)
    : { data: [], error: null };
  if (studentNames.error) {
    throw new Error("Impossible de charger les étudiants des files Scolarité.");
  }
  const nameById = new Map(
    ((studentNames.data ?? []) as { id: string; nom: string; prenom: string | null }[]).map(
      (student) => [student.id, [student.prenom, student.nom].filter(Boolean).join(" ")]
    )
  );
  const studentName = (id: string) => nameById.get(id) ?? "Étudiant introuvable";
  const treatmentItems: ScolariteTaskItem[] = [
    ...enrollments.map((row) => ({
      id: row.id,
      kind: "enrollment" as const,
      studentName: studentName(row.student_id),
      detail: row.enrollment_number
        ? `Inscription ${row.enrollment_number}`
        : "Inscription administrative",
      status: row.status,
    })),
    ...grades.map((row) => ({
      id: row.id,
      kind: "grade" as const,
      studentName: studentName(row.student_id),
      detail: row.score === null ? "Note sans score" : `Score ${row.score}`,
      status: row.status,
    })),
    ...results.map((row) => ({
      id: row.id,
      kind: "result" as const,
      studentName: studentName(row.student_id),
      detail: [
        row.average === null ? "Moyenne absente" : `Moyenne ${row.average}`,
        row.decision ? `décision ${row.decision}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      status: row.status,
    })),
  ];

  // Écran cohorte de progression (#189) : résultats validés/publiés,
  // parcours, règle rattachée et décisions déjà enregistrées. Tables
  // non déployées signalées, jamais simulées.
  let cohortResults = await access.supabase
    .from("student_results")
    .select("id,student_id,status,decision,credits_earned,academic_year_id,academic_rule_id")
    .eq("school_id", schoolId)
    .in("status", ["validated", "published"])
    .order("created_at", { ascending: false })
    .limit(100);
  if (
    cohortResults.error &&
    (cohortResults.error.code === "42703" || cohortResults.error.code === "PGRST204")
  ) {
    const legacy = await access.supabase
      .from("student_results")
      .select("id,student_id,status,decision,credits_earned,academic_year_id")
      .eq("school_id", schoolId)
      .in("status", ["validated", "published"])
      .order("created_at", { ascending: false })
      .limit(100);
    cohortResults = {
      data: (legacy.data ?? []).map((row: Record<string, unknown>) => ({
        ...row,
        academic_rule_id: null,
      })),
      error: legacy.error,
    } as unknown as typeof cohortResults;
  }
  type CohortResultRow = {
    id: string;
    student_id: string;
    status: string;
    decision: string | null;
    credits_earned: number | null;
    academic_year_id: string;
    academic_rule_id: string | null;
  };
  const cohortResultRows = (cohortResults.data ?? []) as CohortResultRow[];
  const cohortStudentIds = [...new Set(cohortResultRows.map((row) => row.student_id))];
  const [pathsResult, progressionsResult] = await Promise.all([
    cohortStudentIds.length
      ? access.supabase
          .from("student_academic_paths")
          .select("id,student_id,status")
          .eq("school_id", schoolId)
          .in("student_id", cohortStudentIds)
      : Promise.resolve({ data: [], error: null }),
    access.supabase
      .from("student_progressions")
      .select("id,path_id,academic_year_id,outcome,result_id")
      .eq("school_id", schoolId)
      .limit(500),
  ]);
  const cohortUnavailable = Boolean(
    cohortResults.error || pathsResult.error || progressionsResult.error
  );
  const ruleIds = [
    ...new Set(cohortResultRows.map((row) => row.academic_rule_id).filter(Boolean)),
  ] as string[];
  const rulesResult = ruleIds.length
    ? await access.supabase
        .from("academic_rules")
        .select("id,is_active,min_credits_to_progress,allow_repeat_year,max_repeat_count,allow_makeup_exams")
        .eq("school_id", schoolId)
        .in("id", ruleIds)
    : { data: [], error: null };
  const ruleById = new Map(
    ((rulesResult.data ?? []) as (ProgressionRule & { id: string })[]).map((rule) => [
      rule.id,
      rule,
    ])
  );
  const pathByStudent = new Map<string, string>();
  for (const path of (pathsResult.data ?? []) as {
    id: string;
    student_id: string;
    status: string;
  }[]) {
    if (!pathByStudent.has(path.student_id) || path.status === "active") {
      pathByStudent.set(path.student_id, path.id);
    }
  }
  type ProgressionRow = {
    path_id: string;
    academic_year_id: string;
    outcome: ProgressionOutcome;
    result_id: string | null;
  };
  const progressionRows = (progressionsResult.data ?? []) as ProgressionRow[];
  const cohortNamesResult = cohortStudentIds.length
    ? await access.supabase
        .from("students")
        .select("id,nom,prenom")
        .eq("school_id", schoolId)
        .in("id", cohortStudentIds)
    : { data: [], error: null };
  const cohortNameById = new Map(
    ((cohortNamesResult.data ?? []) as { id: string; nom: string; prenom: string | null }[]).map(
      (student) => [student.id, [student.prenom, student.nom].filter(Boolean).join(" ")]
    )
  );
  const cohortRows: ProgressionCohortRow[] = cohortResultRows.map((row) => {
    const pathId = pathByStudent.get(row.student_id) ?? null;
    const decided = progressionRows.find(
      (entry) =>
        entry.result_id === row.id ||
        (pathId !== null &&
          entry.path_id === pathId &&
          entry.academic_year_id === row.academic_year_id)
    );
    return {
      resultId: row.id,
      pathId,
      academicYearId: row.academic_year_id,
      studentName: cohortNameById.get(row.student_id) ?? "Étudiant introuvable",
      resultStatus: row.status,
      resultDecision: row.decision,
      creditsEarned: row.credits_earned,
      rule: row.academic_rule_id ? (ruleById.get(row.academic_rule_id) ?? null) : null,
      repeatCount: pathId
        ? progressionRows.filter(
            (entry) => entry.path_id === pathId && entry.outcome === "repeating"
          ).length
        : 0,
      decidedOutcome: decided?.outcome ?? null,
    };
  });

  return (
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
            <h1 className={styles.title}>Scolarité</h1>
            <p className={styles.lead}>
              {totalPendingTasks(counts)} tâche(s) en attente. Saisie, validation et
              publication restent des actions séparées, chacune tracée.
            </p>
          </div>
          <span className={styles.context}>{access.school.name}</span>
        </header>
        <section className={styles.panel}>
          <div className={styles.panelBody}>
            <ul className={styles.panelList}>
              {queues.map((queue) => (
                <li key={queue.key} className={styles.listRow}>
                  <div className={styles.listMain}>
                    <span className={styles.listTitle}>{queue.label}</span>
                    <span className={styles.listMeta}>Action : {queue.action}</span>
                  </div>
                  <span className={styles.pill}>{queue.count}</span>
                  <Link className={styles.inlineLink} href={`/${slug}${queue.href_suffix}`}>
                    Ouvrir
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
        <ScolariteTreatment
          slug={slug}
          role={access.role}
          items={treatmentItems}
          unavailableKinds={unavailableKinds}
        />
        <ProgressionCohort
          slug={slug}
          rows={cohortRows}
          unavailable={cohortUnavailable}
        />
      </div>
    </SchoolShell>
  );
}
