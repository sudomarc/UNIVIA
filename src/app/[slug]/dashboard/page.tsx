import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { getSchoolFinanceSummary } from "@/lib/school-finance-summary";
import { dayWindow } from "@/lib/dashboard";
import { schoolInstant } from "@/lib/time";
import { buildDirectorDashboardSummary, type DirectorDashboardSummary } from "@/lib/director-dashboard";
import { getDirectorActions, type DirectorActions } from "@/lib/director-actions";
import DirectorDashboardLive from "@/components/dashboard/DirectorDashboardLive";
import RoleDashboardInsights from "@/components/dashboard/RoleDashboardInsights";
import { buildClassDistribution, buildFinancePeriodTrend, type ClassDistributionRow, type FinancePeriodRow } from "@/lib/role-dashboard";
import SchoolShell from "@/components/schools/SchoolShell";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Tableau de bord — UNIVIA" };

const ROLE_LABEL: Record<string, string> = {
  director: "Directeur",
  admin: "Administrateur",
  accountant: "Comptable",
  registrar: "Responsable scolarité",
  teacher: "Enseignant",
  admissions: "Admissions",
};

type CourseRow = {
  id: string;
  nom: string;
  classe_id: string;
  jour_semaine: string | number;
  salle: string | null;
  heure_debut: string;
  heure_fin: string;
};

function money(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
}

type DashboardSearchParams = {
  date?: string | string[];
  classe?: string | string[];
  cours?: string | string[];
};

function isValidSchoolDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function Metric({ label, value, hint }: { label: string; value: string | number; hint: string }) {
  return (
    <article className={styles.metric}>
      <div className={styles.metricLabel}>{label}</div>
      <div className={styles.metricValue}>{value}</div>
      <div className={styles.metricHint}>{hint}</div>
    </article>
  );
}

export default async function SchoolDashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<DashboardSearchParams>;
}) {
  const [{ slug }, dashboardQuery] = await Promise.all([params, searchParams]);
  const jar = await cookies();
  const result = await resolveSchoolAccess(
    jar.get(SESSION_COOKIE)?.value,
    slug,
    jar.get(REFRESH_COOKIE)?.value
  );
  if (!result.ok) {
    if (result.status === 401) redirect("/login");
    if (result.status === 404) notFound();
    redirect("/dashboard");
  }

  const { access } = result;
  const { school, role, supabase, teacherId } = access;
  if (role === "admissions") redirect(`/${slug}/admissions`);
  const canFinance = role === "accountant" && roleCanAccess(role, "finance_read");
  const canAcademic = roleCanAccess(role, "academic_write");

  let studentsCount = 0;
  let classesCount = 0;
  let teachersCount = 0;
  let coursesCount = 0;

  if (canAcademic && role !== "director") {
    const [students, classes, teachers, courses] = await Promise.all([
      supabase.from("students").select("id", { count: "exact", head: true })
        .eq("school_id", school.id).eq("is_demo", school.is_demo).is("archived_at", null),
      supabase.from("classes").select("id", { count: "exact", head: true })
        .eq("school_id", school.id).eq("is_demo", school.is_demo).is("archived_at", null),
      supabase.from("teachers").select("id", { count: "exact", head: true })
        .eq("school_id", school.id).eq("is_demo", school.is_demo).is("archived_at", null),
      supabase.from("courses").select("id", { count: "exact", head: true })
        .eq("school_id", school.id).eq("is_demo", school.is_demo).is("archived_at", null),
    ]);
    if (students.error || classes.error || teachers.error || courses.error) {
      throw new Error("Impossible de charger les indicateurs scolaires de cet établissement.");
    }
    studentsCount = students.count ?? 0;
    classesCount = classes.count ?? 0;
    teachersCount = teachers.count ?? 0;
    coursesCount = courses.count ?? 0;
  }

  let collected = 0;
  let expensesTotal = 0;
  let scheduledFees = 0;
  if (canFinance) {
    try {
      // The accountant dashboard receives totals only; no individual
      // payment or expense rows are exposed by this helper.
      const finance = await getSchoolFinanceSummary(access);
      collected = finance.collected;
      expensesTotal = finance.expenses;
      scheduledFees = finance.scheduledFees;
    } catch {
      throw new Error("Impossible de charger les indicateurs financiers de cet établissement.");
    }
  }

  let directorSummary: DirectorDashboardSummary | null = null;
  let directorActions: DirectorActions | null = null;
  let directorFinance: { collected: number; expenses: number; scheduledFees: number } | null = null;
  let directorDate = "";
  let directorClassOptions: string[] = [];
  let directorCourseOptions: string[] = [];
  let directorClassFilter = "";
  let directorCourseFilter = "";
  let roleAttendanceSummary: DirectorDashboardSummary | null = null;
  let classDistribution: ClassDistributionRow[] = [];
  let financeTrend: FinancePeriodRow[] = [];
  if (role === "director") {
    const today = schoolInstant();
    const requestedDate = Array.isArray(dashboardQuery.date) ? dashboardQuery.date[0] ?? "" : dashboardQuery.date ?? "";
    const selectedDate = isValidSchoolDate(requestedDate) ? requestedDate : today.jour;
    const requestedClass = Array.isArray(dashboardQuery.classe) ? dashboardQuery.classe[0] ?? "" : dashboardQuery.classe ?? "";
    const requestedCourse = Array.isArray(dashboardQuery.cours) ? dashboardQuery.cours[0] ?? "" : dashboardQuery.cours ?? "";
    const selectedWeekday = new Date(`${selectedDate}T12:00:00.000Z`).getUTCDay();
    directorDate = selectedDate;
    const { startAt, endAt } = dayWindow(selectedDate);
    const PAGE_SIZE = 1000;

    const courses: Array<{
      id: string;
      nom: string;
      classe_id: string;
      salle: string | null;
      heure_debut: string;
      heure_fin: string;
    }> = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const result = await supabase.from("courses")
        .select("id,nom,classe_id,salle,heure_debut,heure_fin")
        .eq("school_id", school.id)
        .eq("is_demo", school.is_demo)
        .eq("jour_semaine", selectedWeekday)
        .is("archived_at", null)
        .order("heure_debut")
        .order("id")
        .range(offset, offset + PAGE_SIZE - 1);
      if (result.error) throw new Error("Impossible de charger les cours du jour.");
      const page = result.data ?? [];
      courses.push(...page);
      if (page.length < PAGE_SIZE) break;
    }

    const classIds = [...new Set(courses.map((course) => course.classe_id))];
    const classes: Array<{ id: string; nom: string }> = [];
    if (classIds.length) {
      const classesResult = await supabase.from("classes").select("id,nom")
        .eq("school_id", school.id)
        .eq("is_demo", school.is_demo)
        .is("archived_at", null)
        .in("id", classIds);
      if (classesResult.error) throw new Error("Impossible de charger les classes du jour.");
      classes.push(...(classesResult.data ?? []));
    }

    const students: Array<{ id: string; classe_id: string | null }> = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const result = await supabase.from("students")
        .select("id,classe_id")
        .eq("school_id", school.id)
        .eq("is_demo", school.is_demo)
        .is("archived_at", null)
        .order("id")
        .range(offset, offset + PAGE_SIZE - 1);
      if (result.error) throw new Error("Impossible de charger les effectifs actifs.");
      const page = result.data ?? [];
      students.push(...page);
      if (page.length < PAGE_SIZE) break;
    }

    const attendance: Array<{
      student_id: string;
      course_id: string;
      statut: string;
      source: string;
    }> = [];
    const courseIds = courses.map((course) => course.id);
    const COURSE_BATCH_SIZE = 100;
    for (let index = 0; index < courseIds.length; index += COURSE_BATCH_SIZE) {
      const courseBatch = courseIds.slice(index, index + COURSE_BATCH_SIZE);
      for (let offset = 0; ; offset += PAGE_SIZE) {
        const result = await supabase.from("attendance")
          .select("student_id,course_id,statut,source")
          .eq("school_id", school.id)
          .in("course_id", courseBatch)
          .gte("scanned_at", startAt)
          .lt("scanned_at", endAt)
          .order("scanned_at")
          .order("student_id")
          .order("course_id")
          .range(offset, offset + PAGE_SIZE - 1);
        if (result.error) throw new Error("Impossible de charger les présences du jour.");
        const page = result.data ?? [];
        attendance.push(...page);
        if (page.length < PAGE_SIZE) break;
      }
    }

    const completeSummary = buildDirectorDashboardSummary({
      students,
      courses,
      classes,
      attendance,
    });
    classDistribution = buildClassDistribution(classes, students);
    directorClassOptions = [...new Set(completeSummary.rows.map((row) => row.className))].sort((a, b) => a.localeCompare(b, "fr"));
    directorCourseOptions = [...new Set(completeSummary.rows.map((row) => row.course))].sort((a, b) => a.localeCompare(b, "fr"));
    directorClassFilter = directorClassOptions.includes(requestedClass) ? requestedClass : "";
    directorCourseFilter = directorCourseOptions.includes(requestedCourse) ? requestedCourse : "";
    directorSummary = {
      ...completeSummary,
      rows: completeSummary.rows.filter((row) =>
        (!directorClassFilter || row.className === directorClassFilter) &&
        (!directorCourseFilter || row.course === directorCourseFilter)
      ),
    };

    // Fetch actionable items for "À traiter aujourd'hui"
    try {
      directorActions = await getDirectorActions(access, directorDate);
    } catch {
      // Silently ignore — if the helper fails, we just show no action items
      directorActions = { items: [] };
    }

    // Fetch finance summary for director (monthly collections)
    if (roleCanAccess(role, "finance_read")) {
      try {
        const finance = await getSchoolFinanceSummary(access);
        directorFinance = {
          collected: finance.collected,
          expenses: finance.expenses,
          scheduledFees: finance.scheduledFees,
        };
      } catch {
        // Silently ignore — if finance fetch fails, indicator will show "—"
      }
    }
  }

  if (role === "admin" || role === "registrar") {
    const today = schoolInstant();
    const PAGE_SIZE = 1000;
    const classes: Array<{ id: string; nom: string }> = [];
    const students: Array<{ id: string; classe_id: string | null }> = [];
    const courses: Array<{
      id: string;
      nom: string;
      classe_id: string;
      salle: string | null;
      heure_debut: string;
      heure_fin: string;
    }> = [];

    for (let offset = 0; ; offset += PAGE_SIZE) {
      const result = await supabase.from("classes")
        .select("id,nom")
        .eq("school_id", school.id)
        .eq("is_demo", school.is_demo)
        .is("archived_at", null)
        .order("id")
        .range(offset, offset + PAGE_SIZE - 1);
      if (result.error) throw new Error("Impossible de charger les classes actives.");
      const page = result.data ?? [];
      classes.push(...page);
      if (page.length < PAGE_SIZE) break;
    }

    for (let offset = 0; ; offset += PAGE_SIZE) {
      const result = await supabase.from("students")
        .select("id,classe_id")
        .eq("school_id", school.id)
        .eq("is_demo", school.is_demo)
        .is("archived_at", null)
        .order("id")
        .range(offset, offset + PAGE_SIZE - 1);
      if (result.error) throw new Error("Impossible de charger les effectifs actifs.");
      const page = result.data ?? [];
      students.push(...page);
      if (page.length < PAGE_SIZE) break;
    }

    for (let offset = 0; ; offset += PAGE_SIZE) {
      const result = await supabase.from("courses")
        .select("id,nom,classe_id,salle,heure_debut,heure_fin")
        .eq("school_id", school.id)
        .eq("is_demo", school.is_demo)
        .eq("jour_semaine", today.jourSemaine)
        .is("archived_at", null)
        .order("heure_debut")
        .order("id")
        .range(offset, offset + PAGE_SIZE - 1);
      if (result.error) throw new Error("Impossible de charger les cours du jour.");
      const page = result.data ?? [];
      courses.push(...page);
      if (page.length < PAGE_SIZE) break;
    }

    const attendance: Array<{
      student_id: string;
      course_id: string;
      statut: string;
      source: string;
    }> = [];
    const courseIds = courses.map((course) => course.id);
    const { startAt, endAt } = dayWindow(today.jour);
    for (let index = 0; index < courseIds.length; index += 100) {
      const courseBatch = courseIds.slice(index, index + 100);
      for (let offset = 0; ; offset += PAGE_SIZE) {
        const result = await supabase.from("attendance")
          .select("student_id,course_id,statut,source")
          .eq("school_id", school.id)
          .in("course_id", courseBatch)
          .gte("scanned_at", startAt)
          .lt("scanned_at", endAt)
          .order("scanned_at")
          .order("student_id")
          .order("course_id")
          .range(offset, offset + PAGE_SIZE - 1);
        if (result.error) throw new Error("Impossible de charger les présences du jour.");
        const page = result.data ?? [];
        attendance.push(...page);
        if (page.length < PAGE_SIZE) break;
      }
    }

    classDistribution = buildClassDistribution(classes, students);
    roleAttendanceSummary = buildDirectorDashboardSummary({
      students,
      courses,
      classes,
      attendance,
    });
  }

  let courseRows: CourseRow[] = [];
  let classNames = new Map<string, string>();
  if (role === "teacher" && teacherId) {
    const [courses, classes] = await Promise.all([
      supabase.from("courses")
        .select("id,nom,classe_id,jour_semaine,salle,heure_debut,heure_fin")
        .eq("school_id", school.id)
        .eq("teacher_id", teacherId)
        .eq("is_demo", school.is_demo)
        .is("archived_at", null)
        .order("jour_semaine")
        .order("heure_debut"),
      supabase.from("classes").select("id,nom")
        .eq("school_id", school.id)
        .eq("is_demo", school.is_demo)
        .is("archived_at", null),
    ]);
    if (courses.error || classes.error) throw new Error("Impossible de charger votre emploi du temps.");
    courseRows = (courses.data ?? []) as CourseRow[];
    classNames = new Map((classes.data ?? []).map((item) => [item.id, item.nom]));

    const today = schoolInstant();
    const todayCourses = courseRows
      .filter((course) => Number(course.jour_semaine) === today.jourSemaine)
      .map((course) => ({ ...course, jour_semaine: Number(course.jour_semaine) }));
    const courseIds = todayCourses.map((course) => course.id);
    const classIds = [...new Set(todayCourses.map((course) => course.classe_id))];

    if (courseIds.length > 0 && classIds.length > 0) {
      const PAGE_SIZE = 1000;
      const students: Array<{ id: string; classe_id: string | null }> = [];
      for (let offset = 0; ; offset += PAGE_SIZE) {
        const result = await supabase.from("students")
          .select("id,classe_id")
          .eq("school_id", school.id)
          .eq("is_demo", school.is_demo)
          .is("archived_at", null)
          .in("classe_id", classIds)
          .order("id")
          .range(offset, offset + PAGE_SIZE - 1);
        if (result.error) throw new Error("Impossible de charger les effectifs de vos classes.");
        const page = result.data ?? [];
        students.push(...page);
        if (page.length < PAGE_SIZE) break;
      }

      const attendance: Array<{
        student_id: string;
        course_id: string;
        statut: string;
        source: string;
      }> = [];
      const { startAt, endAt } = dayWindow(today.jour);
      for (let index = 0; index < courseIds.length; index += 100) {
        const courseBatch = courseIds.slice(index, index + 100);
        for (let offset = 0; ; offset += PAGE_SIZE) {
          const result = await supabase.from("attendance")
            .select("student_id,course_id,statut,source")
            .eq("school_id", school.id)
            .in("course_id", courseBatch)
            .gte("scanned_at", startAt)
            .lt("scanned_at", endAt)
            .order("scanned_at")
            .order("student_id")
            .order("course_id")
            .range(offset, offset + PAGE_SIZE - 1);
          if (result.error) throw new Error("Impossible de charger les présences de vos cours.");
          const page = result.data ?? [];
          attendance.push(...page);
          if (page.length < PAGE_SIZE) break;
        }
      }

      const visibleClasses = classIds
        .filter((id) => classNames.has(id))
        .map((id) => ({ id, nom: classNames.get(id)! }));
      roleAttendanceSummary = buildDirectorDashboardSummary({
        students,
        courses: todayCourses,
        classes: visibleClasses,
        attendance,
      });
    }
  }

  if (canFinance) {
    const today = schoolInstant();
    const year = Number(today.jour.slice(0, 4));
    const month = Number(today.jour.slice(5, 7));
    const startDate = new Date(Date.UTC(year, month - 6, 1)).toISOString().slice(0, 10);
    const endDate = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
    const PAGE_SIZE = 1000;
    const payments: Array<{ montant_gnf: number | string | null; recu_le: string }> = [];
    const expenses: Array<{ montant_gnf: number | string | null; date_depense: string }> = [];

    for (let offset = 0; ; offset += PAGE_SIZE) {
      const result = await supabase.from("payments")
        .select("id,montant_gnf,recu_le")
        .eq("school_id", school.id)
        .gte("recu_le", startDate)
        .lt("recu_le", endDate)
        .order("id")
        .range(offset, offset + PAGE_SIZE - 1);
      if (result.error) throw new Error("Impossible de charger les tendances d'encaissement.");
      const page = result.data ?? [];
      payments.push(...page);
      if (page.length < PAGE_SIZE) break;
    }

    for (let offset = 0; ; offset += PAGE_SIZE) {
      const result = await supabase.from("expenses")
        .select("id,montant_gnf,date_depense")
        .eq("school_id", school.id)
        .gte("date_depense", startDate)
        .lt("date_depense", endDate)
        .order("id")
        .range(offset, offset + PAGE_SIZE - 1);
      if (result.error) throw new Error("Impossible de charger les tendances de dépenses.");
      const page = result.data ?? [];
      expenses.push(...page);
      if (page.length < PAGE_SIZE) break;
    }

    financeTrend = buildFinancePeriodTrend(today.jour, payments, expenses);
  }

  const title = role === "teacher"
    ? "Mon espace pédagogique"
    : role === "accountant"
      ? "Situation financière"
      : role === "registrar"
        ? "Pilotage de la scolarité"
        : role === "admin"
          ? "Administration opérationnelle"
          : "Pilotage de l’établissement";

  const lead = role === "teacher"
    ? "Votre planning et vos classes, limités aux affectations de votre compte."
    : role === "accountant"
      ? "Suivi des encaissements, des dépenses et des frais de cet établissement."
      : role === "registrar"
        ? "Vue de travail des effectifs et de l’organisation pédagogique."
        : role === "admin"
          ? "État des ressources scolaires et des accès de l’équipe."
          : "Indicateurs académiques, financiers et administratifs de votre établissement.";

  return (
    <SchoolShell schoolName={school.name} slug={slug} role={role} email={access.email}>
      <div className={styles.page}>
        {role !== "director" ? (
          <header className={styles.pageHeader}>
            <div className={styles.pageIntro}>
              <p className={styles.eyebrow}>{ROLE_LABEL[role]} · TABLEAU DE BORD</p>
              <h1 className={styles.title}>{title}</h1>
              <p className={styles.lead}>{lead}</p>
            </div>
            <div className={styles.context}>
              <span>{school.name}</span>
              {school.is_demo ? <span className={styles.pill}>Démonstration</span> : null}
            </div>
          </header>
        ) : null}

        {school.is_demo ? (
          <div className={styles.demoNotice}>Environnement de démonstration : les données de cet établissement sont identifiées comme données de test.</div>
        ) : null}

        {role === "teacher" ? (
          <>
            <section className={styles.metrics} aria-label="Indicateurs pédagogiques">
              <Metric label="Cours affectés" value={teacherId ? courseRows.length : "—"} hint="Cours rattachés à votre fiche enseignant" />
              <Metric label="Classes concernées" value={teacherId ? new Set(courseRows.map((course) => course.classe_id)).size : "—"} hint="Classes de vos cours" />
            </section>
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div><h2 className={styles.panelTitle}>Mon emploi du temps</h2><p className={styles.panelHint}>Cours qui vous sont personnellement affectés.</p></div>
              </div>
              {!teacherId ? (
                <div className={styles.empty}>Votre compte n’est pas encore associé à une fiche enseignant. La direction doit effectuer cette association.</div>
              ) : courseRows.length === 0 ? (
                <div className={styles.empty}>Aucun cours ne vous est affecté pour le moment.</div>
              ) : (
                <div className={styles.panelList}>
                  {courseRows.map((course) => (
                    <div className={styles.listRow} key={course.id}>
                      <div className={styles.listMain}>
                        <span className={styles.listTitle}>{course.nom}</span>
                        <span className={styles.listMeta}>{classNames.get(course.classe_id) ?? "Classe"} · {course.jour_semaine}</span>
                      </div>
                      <span className={styles.scheduleTime}>{course.heure_debut}–{course.heure_fin}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : null}

        {role === "accountant" ? (
          <>
            <section className={styles.metrics} aria-label="Indicateurs financiers">
              <Metric label="Encaissements" value={money(collected)} hint="Total des encaissements de l'établissement" />
              <Metric label="Dépenses" value={money(expensesTotal)} hint="Total des dépenses de l'établissement" />
              <Metric label="Solde net" value={money(collected - expensesTotal)} hint="Encaissements moins dépenses de l'établissement" />
              <Metric label="Frais programmés" value={money(scheduledFees)} hint="Total des grilles de frais, hors impayés" />
            </section>
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div><h2 className={styles.panelTitle}>Périmètre comptable</h2><p className={styles.panelHint}>Les données affichées sont limitées à {school.name}.</p></div>
              </div>
              <div className={styles.panelBody}>
                <p className={styles.lead}>Les encaissements, les dépenses, les règlements et les frais sont consultables dans l’espace Comptabilité. Aucun indicateur scolaire individuel n’est exposé dans votre espace.</p>
              </div>
            </section>
          </>
        ) : null}

        {role === "registrar" ? (
          <>
            <section className={styles.metrics} aria-label="Indicateurs de scolarité">
              <Metric label="Élèves" value={studentsCount} hint="Dossiers actifs de l’établissement" />
              <Metric label="Classes" value={classesCount} hint="Classes non archivées" />
              <Metric label="Enseignants" value={teachersCount} hint="Fiches actives" />
              <Metric label="Cours" value={coursesCount} hint="Cours non archivés" />
            </section>
            <section className={styles.layoutTwo}>
              <article className={styles.panel}>
                <div className={styles.panelHeader}><div><h2 className={styles.panelTitle}>Organisation pédagogique</h2><p className={styles.panelHint}>Ressources de l’établissement.</p></div></div>
                <div className={styles.panelList}>
                  <div className={styles.listRow}><span className={styles.listTitle}>Dossiers élèves</span><span className={styles.pill}>{studentsCount}</span></div>
                  <div className={styles.listRow}><span className={styles.listTitle}>Classes</span><span className={styles.pill}>{classesCount}</span></div>
                  <div className={styles.listRow}><span className={styles.listTitle}>Enseignants</span><span className={styles.pill}>{teachersCount}</span></div>
                  <div className={styles.listRow}><span className={styles.listTitle}>Cours</span><span className={styles.pill}>{coursesCount}</span></div>
                </div>
              </article>
              <article className={styles.panel}>
                <div className={styles.panelHeader}><div><h2 className={styles.panelTitle}>Travail de scolarité</h2><p className={styles.panelHint}>Accès aux opérations autorisées.</p></div></div>
                <div className={styles.panelBody}>
                  <p className={styles.lead}>Gérez les dossiers élèves, la structure académique, les cours, les présences et les grilles de frais.</p>
                  <p className={styles.panelHint}>Les opérations de scolarité sont accessibles dans la rubrique Vie scolaire de la navigation.</p>
                </div>
              </article>
            </section>
          </>
        ) : null}

        {role === "director" && directorSummary ? (
          <DirectorDashboardLive
            slug={slug}
            schoolName={school.name}
            date={directorDate}
            isDemo={school.is_demo}
            summary={directorSummary}
            actions={directorActions ?? { items: [] }}
            finance={directorFinance}
            classOptions={directorClassOptions}
            courseOptions={directorCourseOptions}
            classFilter={directorClassFilter}
            courseFilter={directorCourseFilter}
          />
        ) : null}



        {role === "admin" ? (
          <>
            <section className={styles.metrics} aria-label="Indicateurs d'administration">
              <Metric label="Élèves" value={studentsCount} hint="Dossiers actifs de l’établissement" />
              <Metric label="Enseignants" value={teachersCount} hint="Fiches actives" />
              <Metric label="Classes" value={classesCount} hint="Classes non archivées" />
              <Metric label="Cours" value={coursesCount} hint="Cours non archivés" />
            </section>
            <section className={styles.layoutTwo}>
              <article className={styles.panel}>
                <div className={styles.panelHeader}><div><h2 className={styles.panelTitle}>Ressources opérationnelles</h2><p className={styles.panelHint}>Principaux volumes scolaires de cet établissement.</p></div></div>
                <div className={styles.panelList}>
                  <div className={styles.listRow}><span className={styles.listTitle}>Dossiers élèves suivis</span><span className={styles.pill}>{studentsCount}</span></div>
                  <div className={styles.listRow}><span className={styles.listTitle}>Enseignants actifs</span><span className={styles.pill}>{teachersCount}</span></div>
                  <div className={styles.listRow}><span className={styles.listTitle}>Cours organisés</span><span className={styles.pill}>{coursesCount}</span></div>
                </div>
              </article>
              <article className={styles.panel}>
                <div className={styles.panelHeader}><div><h2 className={styles.panelTitle}>Contrôle opérationnel</h2><p className={styles.panelHint}>Ressources à suivre au quotidien.</p></div></div>
                <div className={styles.panelBody}>
                  <p className={styles.lead}>Suivez l’organisation pédagogique, la disponibilité des comptes et les opérations financières autorisées à votre rôle.</p>
                  <p className={styles.panelHint}>Les vues de vie scolaire, d’équipe et de comptabilité sont disponibles dans la navigation. Chaque rubrique conserve ses propres contrôles et autorisations.</p>
                </div>
              </article>
            </section>
          </>
        ) : null}
        {role === "director" ? (
          <RoleDashboardInsights
            role="director"
            classDistribution={classDistribution}
          />
        ) : null}
        {role === "admin" || role === "registrar" ? (
          <RoleDashboardInsights
            role={role}
            classDistribution={classDistribution}
            attendance={roleAttendanceSummary}
          />
        ) : null}
        {role === "teacher" && roleAttendanceSummary ? (
          <RoleDashboardInsights role="teacher" attendance={roleAttendanceSummary} />
        ) : null}
        {role === "accountant" ? (
          <RoleDashboardInsights role="accountant" financeTrend={financeTrend} />
        ) : null}

      </div>
    </SchoolShell>
  );
}
