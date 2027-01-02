"use client";

/**
 * Démo parité app (/demo/etablissement-1).
 *
 * Rend les MÊMES composants que l'application : SchoolShell (navigation
 * par rôle via getSchoolNavigation), DirectorDashboardLive /
 * RoleDashboardInsights et les workspaces réels de
 * src/components/schools/. Leurs appels /api/* sont interceptés
 * localement (aucun réseau, jamais Production) et répondus depuis un
 * état fictif unique partagé entre rôles : l'action d'un rôle impacte
 * la vision des autres quand on change de rôle dans le sélecteur.
 * La navigation interne reste dans la démo (écran local synchronisé
 * avec le hash #rôle/écran).
 */
import { useCallback, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import SchoolShell from "@/components/schools/SchoolShell";
import ActionInbox from "@/components/schools/ActionInbox";
import NowFocus from "@/components/schools/NowFocus";
import OverdueBulkRelance from "@/components/schools/OverdueBulkRelance";
import DirectorDashboardLive from "@/components/dashboard/DirectorDashboardLive";
import RoleDashboardInsights from "@/components/dashboard/RoleDashboardInsights";
import AcademicStructureManager from "@/components/schools/AcademicStructureManager";
import AcademicStructureWorkspace from "@/components/schools/AcademicStructureWorkspace";
import AccountingWorkspace, { type ExpenseRecord } from "@/components/schools/AccountingWorkspace";
import AccountingSegments from "@/components/schools/AccountingSegments";
import AdmissionsWorkspace from "@/components/schools/AdmissionsWorkspace";
import AttendanceWorkspace from "@/components/schools/AttendanceWorkspace";
import { formatFrDate, paymentValidationLabel } from "@/lib/display-labels";
import FeeManager from "@/components/schools/FeeManager";
import FeeObligationGeneration from "@/components/schools/FeeObligationGeneration";
import GradeEntryGrid, { type GradeGridComponent } from "@/components/schools/GradeEntryGrid";
import NotificationCenter from "@/components/schools/NotificationCenter";
import PaymentMethodAdmin from "@/components/schools/PaymentMethodAdmin";
import InstallmentPlanManager from "@/components/schools/InstallmentPlanManager";
import PaymentValidationQueue from "@/components/schools/PaymentValidationQueue";
import ProgressionCohort from "@/components/schools/ProgressionCohort";
import QrWorkspace from "@/components/schools/QrWorkspace";
import ReportsWorkspace from "@/components/schools/ReportsWorkspace";
import ScholarshipDocuments from "@/components/schools/ScholarshipDocuments";
import ScolariteTreatment from "@/components/schools/ScolariteTreatment";
import StudentImport from "@/components/schools/StudentImport";
import StudentManager from "@/components/schools/StudentManager";
import StudentPortal from "@/components/schools/StudentPortal";
import GuardianMonthlyReports from "@/components/schools/GuardianMonthlyReports";
import ParentSpace from "@/components/schools/ParentSpace";
import SettingsHub from "@/components/schools/SettingsHub";
import TeamManager from "@/components/schools/TeamManager";
import AccountWorkspace from "@/components/schools/AccountWorkspace";
import SupportWorkspace from "@/components/schools/SupportWorkspace";
import TeacherWorkspace from "@/components/schools/TeacherWorkspace";
import TeacherPayrollWorkspace from "@/components/schools/TeacherPayrollWorkspace";
import TimetableManager from "@/components/schools/TimetableManager";
import TeachingSessions, { type SessionRow } from "@/components/schools/TeachingSessions";
import CandidatePortal from "@/components/admissions/CandidatePortal";
import { invalidateListCache } from "@/components/schools/listCache";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import barStyles from "./DemoApp.module.css";
import { handleDemoApi } from "@/lib/demo-app-api";
import {
  buildAccountingReport,
  CATEGORIE_DEPENSE_LABEL,
  type CategorieDepense,
} from "@/lib/comptabilite";
import {
  DEMO_ACTORS,
  DEMO_SCHOOL_NAME,
  DEMO_SLUG,
  DEMO_TEACHER_ID,
  buildDemoSettingsHubData,
  className,
  createDemoState,
  demoCollected,
  demoExpensesTotal,
  demoScheduledFees,
  studentName,
  type DemoActor,
  type DemoState,
} from "@/lib/demo-app-store";
import { buildDirectorDashboardSummary } from "@/lib/director-dashboard";
import { buildClassDistribution, buildFinancePeriodTrend } from "@/lib/role-dashboard";
import {
  ACCOUNTING_OUT_OF_SCOPE,
  buildAccountingQueues,
  type PaymentQueueItem,
} from "@/lib/accounting-workspace";
import {
  buildScolariteQueues,
  totalPendingTasks,
  type ScolariteCounts,
  type ScolariteTaskItem,
  scolariteTaskTiming,
  sortScolariteTasksByUrgency,
  summarizeQueueTiming,
} from "@/lib/scolarite-workspace";
import { roleCanAccess, type SchoolRole } from "@/lib/school-permissions";
import { getSchoolNavigation, getSchoolUtilityNavigation } from "@/lib/school-navigation";
import { buildNowFocus } from "@/lib/work-queue";
import {
  isAccountingViewId,
  type AccountingViewId,
} from "@/lib/accounting-views";
import { schoolInstant } from "@/lib/time";
import type { ProgressionCohortRow } from "@/lib/progression-cohort";
import type { TeacherAssignmentDisplay } from "@/lib/teacher-workspace";

// État partagé au niveau module : survit aux router.refresh() des
// workspaces et aux changements de rôle, comme une vraie session.
let sharedState: DemoState | null = null;
let sharedActor: DemoActor = "director";
function demoState(): DemoState {
  if (!sharedState) sharedState = createDemoState();
  return sharedState;
}

const ROLE_ORDER: DemoActor[] = [
  "director",
  "registrar",
  "accountant",
  "teacher",
  "admissions",
  "attendance_agent",
  "student",
  "guardian",
  "candidate",
];

type Screen =
  | "dashboard" | "scolarite" | "grades" | "sessions" | "qr" | "classes"
  | "attendance" | "school-life" | "accounting" | "team" | "reports"
  | "support" | "admissions" | "academic-structure" | "notifications"
  | "settings" | "subscription" | "account" | "portal"
  | "timetable" | "teachers-payroll";

const SCREENS: Screen[] = [
  "dashboard", "scolarite", "grades", "sessions", "qr", "classes",
  "attendance", "school-life", "accounting", "team", "reports",
  "support", "admissions", "academic-structure", "notifications",
  "settings", "subscription", "account", "portal",
  "timetable", "teachers-payroll",
];

/** Chemin réel d'un écran démo (la paie vit sous /teachers/payroll). */
function screenPath(screen: Screen): string {
  return screen === "teachers-payroll"
    ? `/${DEMO_SLUG}/teachers/payroll`
    : `/${DEMO_SLUG}/${screen}`;
}

function screenForHref(href: string): Screen | null {
  const path = href.split("?")[0];
  if (path === `/${DEMO_SLUG}/teachers/payroll`) return "teachers-payroll";
  const segment = path.split("/").filter(Boolean).pop() ?? "";
  // Équipe : domicile unique en barre latérale (/team), comme
  // l'app réelle. Pas de section Équipe dans Paramètres.
  return SCREENS.includes(segment as Screen) ? (segment as Screen) : null;
}

/**
 * Écrans autorisés = navigation réelle du rôle (même
 * getSchoolNavigation que l'app, mode pilote off pour montrer aussi
 * les modules post-pilote) + utilitaires du shell. Aucune entrée
 * démo divergente : si l'app ne montre pas un écran au rôle, la
 * démo ne le montre pas non plus.
 */
function allowedScreens(actor: DemoActor): Screen[] {
  if (actor === "student" || actor === "guardian" || actor === "candidate") return ["portal"];
  const screens: Screen[] = [];
  for (const item of getSchoolNavigation(DEMO_SLUG, actor, false)) {
    const screen = screenForHref(item.href);
    if (screen && !screens.includes(screen)) screens.push(screen);
  }
  for (const item of getSchoolUtilityNavigation(DEMO_SLUG, actor)) {
    const screen = screenForHref(item.href);
    if (screen && !screens.includes(screen)) screens.push(screen);
  }
  if (!screens.includes("notifications")) screens.push("notifications");
  return screens;
}

/** QR réel généré localement (aucun appel à l'API cartes). */
function localQrImageSrc(code: string): string {
  try {
    const qr = QRCode.create(code, { errorCorrectionLevel: "M" }) as unknown as {
      modules: { size: number; data: Uint8Array };
    };
    const { size, data } = qr.modules;
    const quiet = 2;
    const total = size + quiet * 2;
    let rects = "";
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if (data[y * size + x]) rects += `<rect x="${x + quiet}" y="${y + quiet}" width="1" height="1"/>`;
      }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}"><rect width="${total}" height="${total}" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  } catch {
    return "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";
  }
}

function money(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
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

function PageHeader({ eyebrow, title, lead }: { eyebrow: string; title: string; lead: string }) {
  return (
    <header className={styles.pageHeader}>
      <div className={styles.pageIntro}>
        <p className={styles.eyebrow}>{eyebrow}</p>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.lead}>{lead}</p>
      </div>
      <span className={styles.context}>{DEMO_SCHOOL_NAME}</span>
    </header>
  );
}

export default function DemoApp() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [actor, setActor] = useState<DemoActor>("director");
  const [screen, setScreen] = useState<Screen>("dashboard");
  const [settingsSection, setSettingsSection] = useState<string | null>(null);
  const [accountingView, setAccountingView] = useState<AccountingViewId>("synthese");
  const [ficheEleve, setFicheEleve] = useState<{ id: string; segment: "scolarite" | "presence" | "notes" } | null>(null);
  const [version, setVersion] = useState(0);

  const navigate = useCallback((nextActor: DemoActor, nextScreen: Screen) => {
    sharedActor = nextActor;
    setActor(nextActor);
    setScreen(nextScreen);
    invalidateListCache("");
    const hash = `#${nextActor}/${nextScreen}`;
    if (window.location.hash !== hash) window.history.replaceState(null, "", hash);
  }, []);

  // Installation de l'interception fetch AVANT le rendu des workspaces.
  useEffect(() => {
    const originalFetch = window.fetch.bind(window);
    const demoFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const rawUrl =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(rawUrl, window.location.origin);
      if (url.pathname.startsWith(`/${DEMO_SLUG}/`)) {
        // Prefetch RSC des liens du shell : jamais de requête vers les
        // pages tenant réelles depuis la démo.
        return new Response(null, { status: 204 });
      }
      if (!url.pathname.startsWith("/api/")) {
        return originalFetch(input, init);
      }
      if (init?.signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      let body: Record<string, unknown> = {};
      const rawBody = init?.body;
      if (typeof rawBody === "string" && rawBody) {
        try {
          body = JSON.parse(rawBody) as Record<string, unknown>;
        } catch {
          body = {};
        }
      } else if (rawBody instanceof FormData) {
        for (const [key, value] of rawBody.entries()) {
          if (value instanceof File) {
            body.file_name = value.name;
            body.file_size = value.size;
            body.mime_type = value.type;
          } else {
            body[key] = value;
          }
        }
      }
      const result = handleDemoApi(demoState(), sharedActor, method, url.pathname + url.search, body);
      if (method !== "GET") {
        invalidateListCache("");
        // Re-rend les indicateurs calculés depuis l'état partagé.
        window.setTimeout(() => setVersion((value) => value + 1), 0);
      }
      return new Response(result.text ?? JSON.stringify(result.json ?? {}), {
        status: result.status,
        headers: { "Content-Type": result.contentType ?? "application/json" },
      });
    };
    window.fetch = demoFetch as typeof window.fetch;

    const fromHash = () => {
      setFicheEleve(null);
      const match = window.location.hash.replace(/^#/, "").split("/");
      const hashActor = ROLE_ORDER.includes(match[0] as DemoActor) ? (match[0] as DemoActor) : null;
      const hashScreen = SCREENS.includes(match[1] as Screen) ? (match[1] as Screen) : null;
      if (hashActor) {
        const fallback: Screen = allowedScreens(hashActor)[0] ?? "dashboard";
        const target = hashScreen && allowedScreens(hashActor).includes(hashScreen) ? hashScreen : fallback;
        sharedActor = hashActor;
        setActor(hashActor);
        setScreen(target);
      }
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- L'interception fetch doit être installée avant le premier rendu des workspaces.
    setReady(true);
    return () => {
      window.fetch = originalFetch;
      window.removeEventListener("hashchange", fromHash);
    };
  }, []);

  const state = demoState();
  void version;

  const onNavigate = useCallback(
    (href: string) => {
      if (href === "/demo") {
        router.push("/demo");
        return;
      }
      const target = screenForHref(href) ?? allowedScreens(actor)[0] ?? "dashboard";
      const query = new URLSearchParams(href.split("?")[1] ?? "");
      const section = query.get("section");
      const vue = query.get("vue");
      if (isAccountingViewId(vue)) setAccountingView(vue);
      const eleve = query.get("eleve");
      const segment = query.get("segment");
      setFicheEleve(
        eleve
          ? {
              id: eleve,
              segment: segment === "notes" || segment === "presence" ? segment : "scolarite",
            }
          : null
      );
      setSettingsSection(
        target === "subscription"
          ? "licence"
          : target === "settings"
            ? section
            : null
      );
      navigate(actor, allowedScreens(actor).includes(target) ? target : (allowedScreens(actor)[0] ?? "dashboard"));
    },
    [actor, navigate, router]
  );

  // Filet de sécurité : tout lien interne /{slug}/... des workspaces
  // (actions rapides, files, liens contextuels) reste dans la démo.
  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    const anchor = (event.target as HTMLElement).closest?.("a[href]");
    if (!anchor) return;
    const href = anchor.getAttribute("href") ?? "";
    if (href.startsWith(`/${DEMO_SLUG}/`) || href === `/${DEMO_SLUG}`) {
      event.preventDefault();
      onNavigate(href);
    }
  };

  const switchActor = (next: DemoActor) => {
    const fallback: Screen = allowedScreens(next)[0] ?? "dashboard";
    navigate(next, allowedScreens(next).includes(screen) ? screen : fallback);
  };

  const reset = () => {
    sharedState = createDemoState();
    invalidateListCache("");
    setVersion((value) => value + 1);
    navigate(actor, screen);
  };

  const summary = useMemo(
    () =>
      buildDirectorDashboardSummary({
        students: state.students
          .filter((student) => !student.archived_at)
          .map((student) => ({ id: student.id, classe_id: String(student.classe_id) })),
        courses: state.courses
          .filter((course) => Number(course.jour_semaine) === state.weekday)
          .map((course) => ({
            id: course.id,
            nom: String(course.nom),
            classe_id: String(course.classe_id),
            salle: (course.salle as string) ?? null,
            heure_debut: String(course.heure_debut),
            heure_fin: String(course.heure_fin),
          })),
        classes: state.classes.map((classe) => ({ id: classe.id, nom: String(classe.nom) })),
        attendance: state.attendance
          .filter((entry) => String(entry.scanned_at).startsWith(state.today))
          .map((entry) => ({
            student_id: String(entry.student_id),
            course_id: String(entry.course_id),
            statut: String(entry.statut),
            source: String(entry.source ?? "manual"),
          })),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, version]
  );

  const financeTrend = useMemo(
    () =>
      buildFinancePeriodTrend(
        state.today,
        state.payments
          .filter((payment) => payment.validation_status === "validated" || payment.validation_status === "legacy")
          .map((payment) => ({ montant_gnf: Number(payment.montant_gnf ?? 0), recu_le: String(payment.recu_le) })),
        state.expenses.map((expense) => ({
          montant_gnf: Number(expense.montant_gnf ?? 0),
          date_depense: String(expense.date_depense),
        }))
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, version]
  );

  const classDistribution = useMemo(
    () =>
      buildClassDistribution(
        state.classes.map((classe) => ({ id: classe.id, nom: String(classe.nom) })),
        state.students.filter((student) => !student.archived_at).map((student) => ({ classe_id: String(student.classe_id) }))
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, version]
  );

  const bump = useCallback(() => setVersion((value) => value + 1), []);

  const classes = state.classes.map((classe) => ({ id: classe.id, nom: String(classe.nom) }));
  const attendanceStudents = state.students
    .filter((student) => !student.archived_at)
    .map((student) => ({
      id: student.id,
      nom: String(student.nom),
      prenom: (student.prenom as string) ?? null,
      classe_id: String(student.classe_id),
    }));
  const attendanceCourses = (onlyTeacher: boolean) =>
    state.courses
      .filter((course) => !onlyTeacher || course.teacher_id === DEMO_TEACHER_ID)
      .map((course) => ({
        id: course.id,
        nom: String(course.nom),
        classe_id: String(course.classe_id),
        jour_semaine: Number(course.jour_semaine),
        heure_debut: String(course.heure_debut),
        heure_fin: String(course.heure_fin),
      }));

  function renderDashboard(role: SchoolRole): ReactNode {
    // Accueil = « Maintenant » + file de travail uniquement (#588/#590),
    // mêmes composants que l'app ; KPI dans Rapports (renderKpi).
    const queueCount = state.actionRequests.filter(
      (request) =>
        (request.handler_role === role || role === "admin") &&
        ["pending", "in_review"].includes(String(request.status))
    ).length;
    const focus = buildNowFocus({
      role,
      slug: DEMO_SLUG,
      heure: schoolInstant().heure,
      coursesToday: state.courses
        .filter(
          (course) =>
            Number(course.jour_semaine) === state.weekday &&
            (role !== "teacher" || course.teacher_id === DEMO_TEACHER_ID)
        )
        .map((course) => ({
          nom: String(course.nom),
          classe: className(state, course.classe_id),
          salle: (course.salle as string) ?? null,
          heure_debut: String(course.heure_debut).slice(0, 5),
          heure_fin: String(course.heure_fin).slice(0, 5),
        })),
      queueCount,
      paymentsPending: state.payments.filter((payment) => payment.validation_status === "pending").length,
    });
    return (
      <div className={styles.page}>
        <PageHeader
          eyebrow={`${DEMO_ACTORS[role].label.toUpperCase()} · AUJOURD'HUI`}
          title="Aujourd'hui"
          lead="Ce qui attend votre action, rien d'autre. Les indicateurs sont dans Rapports."
        />
        <div className={styles.demoNotice}>
          Environnement de démonstration : les données de cet établissement sont fictives.
        </div>
        <NowFocus focus={focus} onNavigate={onNavigate} hero />
        <ActionInbox slug={DEMO_SLUG} actorRole={role} onChanged={bump} />
      </div>
    );
  }

  function renderKpi(role: SchoolRole): ReactNode {
    if (role === "director") {
      const counts = {
        submitted: state.applications.filter((app) => app.status === "submitted").length,
        underReview: state.applications.filter((app) => app.status === "under_review").length,
        additionalDocsRequested: state.applications.filter((app) => app.status === "additional_docs_requested").length,
      };
      return (
        <>
          <DirectorDashboardLive
            slug={DEMO_SLUG}
            schoolName={DEMO_SCHOOL_NAME}
            date={`${state.today}T08:00:00.000Z`}
            isDemo
            summary={summary}
            applicationCounts={counts}
            admissionsState="available"
            finance={{
              collected: demoCollected(state),
              expenses: demoExpensesTotal(state),
              paymentsCount: state.payments.length,
              scheduledFees: demoScheduledFees(state),
              trend: financeTrend,
            }}
            financeState="available"
            recentActivity={state.activity.slice(0, 8).map((row) => ({
              id: row.id,
              actor_role: (row.actor_role as string) ?? null,
              action: String(row.action),
              entity_table: String(row.entity_table),
              entity_id: (row.entity_id as string) ?? null,
              created_at: String(row.created_at),
            }))}
            quickActions={[
              { href: `/${DEMO_SLUG}/admissions`, label: "Admissions", description: "" },
              { href: `/${DEMO_SLUG}/classes`, label: "Classes & cours", description: "" },
              { href: `/${DEMO_SLUG}/attendance`, label: "Présences", description: "" },
              { href: `/${DEMO_SLUG}/team`, label: "Équipe", description: "" },
              { href: `/${DEMO_SLUG}/reports`, label: "Rapports", description: "" },
            ]}
            searchEnabled
          />
          <RoleDashboardInsights role="director" classDistribution={classDistribution} />
        </>
      );
    }

    const title =
      role === "teacher"
        ? "Mon espace pédagogique"
        : role === "accountant"
          ? "Situation financière"
          : role === "registrar"
            ? "Pilotage de la scolarité"
            : role === "admin"
              ? "Administration opérationnelle"
              : role === "admissions"
                ? "Admissions"
                : "Pointage du jour";
    const lead =
      role === "teacher"
        ? "Votre planning et vos classes, limités aux affectations de votre compte."
        : role === "accountant"
          ? "Suivi des encaissements, des dépenses et des frais de cet établissement."
          : role === "registrar"
            ? "Vue de travail des effectifs et de l'organisation pédagogique."
            : "Indicateurs de votre périmètre (données fictives).";
    const teacherCourses = state.courses.filter((course) => course.teacher_id === DEMO_TEACHER_ID);

    void title;
    void lead;
    return (
      <div>
        {role === "teacher" ? (
          <>
            <section className={styles.metrics} aria-label="Indicateurs pédagogiques">
              <Metric label="Cours affectés" value={teacherCourses.length} hint="Cours rattachés à votre fiche enseignant" />
              <Metric label="Classes concernées" value={new Set(teacherCourses.map((course) => course.classe_id)).size} hint="Classes de vos cours" />
            </section>
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h2 className={styles.panelTitle}>Mon emploi du temps</h2>
                  <p className={styles.panelHint}>Cours qui vous sont personnellement affectés.</p>
                </div>
              </div>
              <div className={styles.panelList}>
                {teacherCourses.map((course) => (
                  <div className={styles.listRow} key={course.id}>
                    <div className={styles.listMain}>
                      <span className={styles.listTitle}>{String(course.nom)}</span>
                      <span className={styles.listMeta}>{className(state, course.classe_id)}</span>
                    </div>
                    <span className={styles.scheduleTime}>
                      {String(course.heure_debut)}–{String(course.heure_fin)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
            <RoleDashboardInsights role="teacher" attendance={summary} />
          </>
        ) : null}
        {role === "accountant" ? (
          <>
            <section className={styles.metrics} aria-label="Indicateurs financiers">
              <Metric label="Encaissements" value={money(demoCollected(state))} hint="Total des encaissements de l'établissement" />
              <Metric label="Dépenses" value={money(demoExpensesTotal(state))} hint="Total des dépenses de l'établissement" />
              <Metric label="Solde net" value={money(demoCollected(state) - demoExpensesTotal(state))} hint="Encaissements moins dépenses" />
              <Metric label="Frais programmés" value={money(demoScheduledFees(state))} hint="Total des grilles de frais, hors impayés" />
            </section>
            <RoleDashboardInsights role="accountant" financeTrend={financeTrend} />
          </>
        ) : null}
        {role === "registrar" || role === "admin" ? (
          <>
            <section className={styles.metrics} aria-label="Indicateurs">
              <Metric label="Élèves" value={state.students.filter((s) => !s.archived_at).length} hint="Dossiers actifs de l'établissement" />
              <Metric label="Classes" value={state.classes.length} hint="Classes non archivées" />
              <Metric label="Enseignants" value={state.teachers.length} hint="Fiches actives" />
              <Metric label="Cours" value={state.courses.length} hint="Cours non archivés" />
            </section>
            <RoleDashboardInsights role={role} classDistribution={classDistribution} attendance={summary} />
          </>
        ) : null}
        {role === "admissions" ? (
          <section className={styles.metrics} aria-label="Indicateurs admissions">
            <Metric label="Candidatures" value={state.applications.length} hint="Dossiers reçus (démo)" />
            <Metric label="À examiner" value={state.applications.filter((app) => ["submitted", "under_review"].includes(String(app.status))).length} hint="Soumises ou en examen" />
            <Metric label="Pièces demandées" value={state.applications.filter((app) => app.status === "additional_docs_requested").length} hint="En attente des candidats" />
          </section>
        ) : null}
        {role === "attendance_agent" ? (
          <section className={styles.metrics} aria-label="Indicateurs de pointage">
            <Metric label="Présents aujourd'hui" value={summary.presentStudents} hint="Pointages enregistrés (démo)" />
            <Metric label="Scans QR" value={summary.qrScans} hint="Scans du jour" />
            <Metric label="Cours du jour" value={summary.plannedCourses} hint="Cours programmés aujourd'hui" />
          </section>
        ) : null}
      </div>
    );
  }

  function renderAccounting(role: SchoolRole): ReactNode {
    const collected = demoCollected(state);
    const spent = demoExpensesTotal(state);
    const queues = buildAccountingQueues({
      payments_pending: state.payments.filter((p) => p.validation_status === "pending").length,
      payments_rejected: state.payments.filter((p) => p.validation_status === "rejected").length,
      payments_legacy: state.payments.filter((p) => p.validation_status === "legacy").length,
    });
    const validationItems: PaymentQueueItem[] = state.payments
      .filter((payment) => ["pending", "legacy", "rejected"].includes(String(payment.validation_status)))
      .map((payment) => {
        const fee = state.fees.find((item) => item.id === payment.fee_id);
        return {
          id: payment.id,
          studentName: studentName(state, payment.student_id),
          feeLabel: fee ? `${String(fee.libelle)} · ${String(fee.annee_scolaire)}` : "Frais introuvables",
          amountGnf: Number(payment.montant_gnf ?? 0),
          receivedOn: String(payment.recu_le),
          status: payment.validation_status as PaymentQueueItem["status"],
          rejectionReason: (payment.rejection_reason as string) ?? null,
        };
      });
    const report = buildAccountingReport({
      payments: state.payments.map((payment) => ({
        id: payment.id,
        montant_gnf: Number(payment.montant_gnf ?? 0),
        recu_le: String(payment.recu_le),
        validation_status: payment.validation_status as never,
        student_name: studentName(state, payment.student_id),
        fee_label:
          (state.fees.find((fee) => fee.id === payment.fee_id)?.libelle as string | undefined) ?? null,
      })),
      expenses: state.expenses.map((expense) => ({
        id: expense.id,
        libelle: String(expense.libelle),
        categorie: (expense.categorie ?? "autre") as CategorieDepense,
        montant_gnf: Number(expense.montant_gnf ?? 0),
        date_depense: String(expense.date_depense),
        cancelled_at: (expense.cancelled_at as string | null) ?? null,
      })),
    });
    const recentPayments = state.payments
      .filter((payment) => payment.validation_status === "validated" || payment.validation_status === "legacy")
      .slice(0, 8);
    return (
      <div className={styles.page}>
        <PageHeader eyebrow="UNIVIA · FINANCES" title="Comptabilité" lead={`Suivi des règlements, des dépenses et des frais programmés de ${DEMO_SCHOOL_NAME}.`} />
        <div className={styles.demoNotice}>Données de démonstration : les opérations affichées sont fictives.</div>
        <AccountingSegments
          key={accountingView}
          initialView={accountingView}
          pendingCount={state.payments.filter((payment) => payment.validation_status === "pending").length}
        >
          {{
            synthese: (
              <>
        <section className={styles.metrics} aria-label="Synthèse financière">
          <Metric label="Encaissements" value={money(collected)} hint="Paiements validés ou historiques" />
          <Metric label="Dépenses" value={money(spent)} hint="Total des dépenses" />
          <Metric label="Solde" value={money(collected - spent)} hint="Encaissements moins dépenses" />
          <Metric label="Frais programmés" value={money(demoScheduledFees(state))} hint="Grilles de frais, pas un montant impayé" />
        </section>
        <section className={styles.twoColumns}>
          <article className={styles.panel}>
            <div className={styles.panelHeader}>
              <div><h2 className={styles.panelTitle}>Derniers encaissements</h2><p className={styles.panelHint}>Règlements validés récents.</p></div>
            </div>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>Élève</th><th>Date</th><th>Montant</th></tr></thead>
                <tbody>
                  {recentPayments.map((payment) => (
                    <tr key={payment.id}>
                      <td>{studentName(state, payment.student_id)}</td>
                      <td>{formatFrDate(String(payment.recu_le))}</td>
                      <td className={styles.money}>{money(Number(payment.montant_gnf ?? 0))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
          <article className={styles.panel}>
            <div className={styles.panelHeader}>
              <div><h2 className={styles.panelTitle}>Dernières dépenses</h2><p className={styles.panelHint}>Dépenses récentes.</p></div>
            </div>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>Dépense</th><th>Date</th><th>Montant</th></tr></thead>
                <tbody>
                  {state.expenses.slice(0, 8).map((expense) => (
                    <tr key={expense.id}>
                      <td>{String(expense.libelle)}<div className={styles.listMeta}>{CATEGORIE_DEPENSE_LABEL[expense.categorie as CategorieDepense] ?? "Autre"}</div></td>
                      <td>{formatFrDate(String(expense.date_depense))}</td>
                      <td className={styles.money}>{money(Number(expense.montant_gnf ?? 0))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </section>
              </>
            ),
            rapport: (
        <section className={styles.panel} aria-label="Rapport comptabilité filtré">
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Rapport filtré</h2>
              <p className={styles.panelHint}>
                Mêmes filtres et totaux à l&apos;écran, en export CSV et en
                impression PDF. Recettes = paiements validés ou historiques
                uniquement ; en attente/rejetés listés mais non comptés.
              </p>
            </div>
          </div>
          <div className={styles.panelBody}>
            <p className={styles.panelHint}>
              {report.totaux.nb_ecritures} écriture(s) · Recettes {money(report.totaux.recettes_gnf)} ·
              Dépenses {money(report.totaux.depenses_gnf)} · Solde {money(report.totaux.solde_gnf)}
              {report.totaux.nb_non_comptabilisees > 0
                ? ` · ${report.totaux.nb_non_comptabilisees} non comptabilisée(s)`
                : ""}
            </p>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>Date</th><th>Type</th><th>Libellé</th><th>Statut</th><th>Montant</th></tr></thead>
                <tbody>
                  {report.rows.slice(0, 50).map((row) => (
                    <tr key={row.id}>
                      <td>{formatFrDate(row.date)}</td>
                      <td>{row.type === "recette" ? "Recette" : "Dépense"}</td>
                      <td>{row.libelle}</td>
                      <td>{row.type === "recette" ? paymentValidationLabel(row.statut) : "Dépense"}{row.counted ? "" : " (non comptée)"}</td>
                      <td className={styles.money}>{money(row.montant_gnf)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
            ),
            "a-traiter": (
              <>
        <section className={styles.panel} aria-label="Files comptables">
          <div className={styles.panelBody}>
            <ul className={styles.panelList}>
              {queues.map((queue) => (
                <li key={queue.key} className={styles.listRow}>
                  <div className={styles.listMain}>
                    <span className={styles.listTitle}>{queue.label}</span>
                    <span className={styles.listMeta}>Action : {queue.action}</span>
                  </div>
                  <span className={styles.pill}>{queue.count ?? "—"}</span>
                </li>
              ))}
            </ul>
            <p className={styles.panelHint}>Hors périmètre de cet espace : {ACCOUNTING_OUT_OF_SCOPE.join(" · ")}.</p>
          </div>
        </section>
        <section className={styles.sectionStack} aria-label="Validation comptable">
          <PaymentValidationQueue slug={DEMO_SLUG} items={validationItems} available />
        </section>
        <section className={styles.sectionStack} aria-label="Relance des impayés">
          <OverdueBulkRelance slug={DEMO_SLUG} />
        </section>
              </>
            ),
            frais: (
              <>
        <section className={styles.sectionStack} aria-label="Génération des obligations">
          <FeeObligationGeneration slug={DEMO_SLUG} role={role} />
        </section>
        <section className={styles.sectionStack} aria-label="Moyens de paiement">
          <PaymentMethodAdmin slug={DEMO_SLUG} role={role} />
        </section>

        <section className={styles.sectionStack} aria-label="Échéanciers étudiants">
          <InstallmentPlanManager slug={DEMO_SLUG} role={role} />
        </section>
        <section className={styles.sectionStack} aria-label="Justificatifs de bourse">
          <ScholarshipDocuments slug={DEMO_SLUG} role={role} />
        </section>
              </>
            ),
            operations: (
        <section className={styles.sectionStack} aria-label="Opérations comptables">
          <div>
            <p className={styles.eyebrow}>SAISIE ET SUIVI</p>
            <h2 className={styles.panelTitle}>Opérations comptables</h2>
          </div>
          <AccountingWorkspace
            slug={DEMO_SLUG}
            initialExpenses={state.expenses.map((expense): ExpenseRecord => ({
              id: expense.id,
              libelle: String(expense.libelle ?? ""),
              categorie: typeof expense.categorie === "string" ? expense.categorie : null,
              montant_gnf: Number(expense.montant_gnf ?? 0),
              date_depense: String(expense.date_depense ?? state.today),
              note: typeof expense.note === "string" ? expense.note : null,
              corrected_at: typeof expense.corrected_at === "string" ? expense.corrected_at : null,
              correction_reason: typeof expense.correction_reason === "string" ? expense.correction_reason : null,
              cancelled_at: typeof expense.cancelled_at === "string" ? expense.cancelled_at : null,
              cancellation_reason: typeof expense.cancellation_reason === "string" ? expense.cancellation_reason : null,
            }))}
            expenseTraceabilityAvailable
          />
        </section>
            ),
          }}
        </AccountingSegments>
      </div>
    );
  }

  function renderScolarite(role: SchoolRole): ReactNode {
    const counts: ScolariteCounts = {
      enrollments_draft: state.enrollments.filter((row) => row.status === "draft").length,
      enrollments_pending: state.enrollments.filter((row) => row.status === "pending").length,
      grades_submitted: state.gradeTasks.filter((row) => row.status === "submitted").length,
      results_calculated: state.results.filter((row) => row.status === "calculated").length,
      results_validated: state.results.filter((row) => row.status === "validated").length,
      applications_submitted: state.applications.filter((app) => ["submitted", "under_review"].includes(String(app.status))).length,
      applications_additional_docs: state.applications.filter((app) => app.status === "additional_docs_requested").length,
    };
    const queues = buildScolariteQueues(counts);
    const items: ScolariteTaskItem[] = sortScolariteTasksByUrgency([
      ...state.enrollments
        .filter((row) => ["draft", "pending"].includes(String(row.status)))
        .map((row) => ({
          id: row.id,
          kind: "enrollment" as const,
          studentName: studentName(state, row.student_id),
          detail: `Inscription ${String(row.enrollment_number ?? "")}`,
          status: String(row.status),
          timing: scolariteTaskTiming({ createdAt: String(row.created_at ?? state.today), todayIso: state.today }),
        })),
      ...state.gradeTasks
        .filter((row) => row.status === "submitted")
        .map((row) => ({
          id: row.id,
          kind: "grade" as const,
          studentName: studentName(state, row.student_id),
          detail: `Score ${String(row.score)}`,
          status: String(row.status),
          timing: scolariteTaskTiming({ createdAt: String(row.created_at ?? state.today), todayIso: state.today }),
        })),
      ...state.results
        .filter((row) => ["calculated", "validated"].includes(String(row.status)))
        .map((row) => ({
          id: row.id,
          kind: "result" as const,
          studentName: studentName(state, row.student_id),
          detail: `Moyenne ${String(row.average)} · décision ${String(row.decision ?? "")}`,
          status: String(row.status),
          timing: scolariteTaskTiming({ createdAt: String(row.created_at ?? state.today), todayIso: state.today }),
        })),
    ].map((item) => ({ ...item, timing: item.timing! })));
    const queueTiming = (predicate: (item: ScolariteTaskItem) => boolean) =>
      summarizeQueueTiming(items.filter(predicate).map((item) => item.timing!)).label;
    const queueTimingByKey: Record<string, string> = {
      inscriptions_brouillon: queueTiming((i) => i.kind === "enrollment" && i.status === "draft"),
      inscriptions_en_attente: queueTiming((i) => i.kind === "enrollment" && i.status === "pending"),
      notes_soumises: queueTiming((i) => i.kind === "grade"),
      resultats_calcules: queueTiming((i) => i.kind === "result" && i.status === "calculated"),
      resultats_valides: queueTiming((i) => i.kind === "result" && i.status === "validated"),
      candidatures_soumises: summarizeQueueTiming(
        state.applications
          .filter((app) => ["submitted", "under_review"].includes(String(app.status)))
          .map((app) => scolariteTaskTiming({ createdAt: String(app.created_at ?? state.today), todayIso: state.today }))
      ).label,
      candidatures_pieces: summarizeQueueTiming(
        state.applications
          .filter((app) => app.status === "additional_docs_requested")
          .map((app) =>
            scolariteTaskTiming({
              createdAt: String(app.created_at ?? state.today),
              dueDate: (app.additional_docs_deadline as string | null) ?? null,
              todayIso: state.today,
            })
          )
      ).label,
    };
    const rule = state.collections["academic-rules"]?.[0];
    const cohortRows: ProgressionCohortRow[] = state.results
      .filter((row) => ["validated", "published"].includes(String(row.status)))
      .map((row) => ({
        resultId: row.id,
        pathId: String(row.path_id ?? `demo1-path-${row.id}`),
        academicYearId: String(row.academic_year_id ?? "demo1-year-2026"),
        studentName: studentName(state, row.student_id),
        resultStatus: String(row.status),
        resultDecision: (row.decision as string) ?? null,
        creditsEarned: Number(row.credits_earned ?? 0),
        rule: rule
          ? {
              is_active: true,
              min_credits_to_progress: Number(rule.min_credits_to_progress ?? 48),
              allow_repeat_year: Boolean(rule.allow_repeat_year),
              max_repeat_count: Number(rule.max_repeat_count ?? 2),
              allow_makeup_exams: Boolean(rule.allow_makeup_exams),
            }
          : null,
        repeatCount: 0,
        decidedOutcome:
          (state.progressions.find((entry) => entry.result_id === row.id)?.outcome as ProgressionCohortRow["decidedOutcome"]) ?? null,
      }));
    return (
      <div className={styles.page}>
        <PageHeader
          eyebrow="GESTION ACADÉMIQUE"
          title="Scolarité"
          lead={`${totalPendingTasks(counts)} tâche(s) en attente. Saisie, validation et publication restent des actions séparées, chacune tracée.`}
        />
        <section className={styles.panel}>
          <div className={styles.panelBody}>
            <ul className={styles.panelList}>
              {queues.map((queue) => (
                <li key={queue.key} className={styles.listRow}>
                  <div className={styles.listMain}>
                    <span className={styles.listTitle}>{queue.label}</span>
                    <span className={styles.listMeta}>Action : {queue.action} · {queueTimingByKey[queue.key] ?? ""}</span>
                  </div>
                  <span className={styles.pill}>{queue.count}</span>
                  <a className={styles.inlineLink} href={`/${DEMO_SLUG}${queue.href_suffix}`}>Ouvrir</a>
                </li>
              ))}
            </ul>
          </div>
        </section>
        <ScolariteTreatment slug={DEMO_SLUG} role={role} items={items} unavailableKinds={[]} />
        <ProgressionCohort slug={DEMO_SLUG} rows={cohortRows} unavailable={false} />
      </div>
    );
  }

  function renderSchoolLife(role: SchoolRole): ReactNode {
    if (role === "teacher") {
      const assignments: TeacherAssignmentDisplay[] = state.courses
        .filter((course) => course.teacher_id === DEMO_TEACHER_ID)
        .map((course) => ({
          id: `demo1-assignment-${course.id}`,
          label: `${String(course.nom)} · ${className(state, course.classe_id)}`,
          groupLabel: className(state, course.classe_id),
          startsOn: "2026-10-01",
          endsOn: "2027-07-31",
          isActive: true,
          closedAt: null,
        }));
      return (
        <div className={styles.page}>
          <PageHeader eyebrow="UNIVIA · ESPACE ENSEIGNANT" title="Mon espace pédagogique" lead={DEMO_SCHOOL_NAME} />
          <TeacherWorkspace slug={DEMO_SLUG} assignments={assignments} assignmentsUnavailable={false} today={state.today} />
          <section className={styles.sectionStack} aria-label="Présences de mes cours">
            <div>
              <p className={styles.eyebrow}>SUIVI QUOTIDIEN</p>
              <h2 className={styles.panelTitle}>Présences de mes cours</h2>
            </div>
            <AttendanceWorkspace slug={DEMO_SLUG} today={state.today} students={attendanceStudents} courses={attendanceCourses(true)} />
          </section>
        </div>
      );
    }
    return (
      <div className={styles.page}>
        <PageHeader eyebrow="ADMINISTRATION ACADÉMIQUE" title="Vie scolaire" lead={`Élèves, structure, frais et présences de ${DEMO_SCHOOL_NAME} (données fictives).`} />
        <section className={styles.sectionStack} aria-label="Élèves">
          <div>
            <p className={styles.eyebrow}>DOSSIERS SCOLAIRES</p>
            <h2 className={styles.panelTitle}>Élèves</h2>
            <p className={styles.lead}>Gestion des dossiers et rattachement aux classes.</p>
          </div>
          <StudentManager slug={DEMO_SLUG} classes={classes} notesAvailable />
        </section>
        <section className={styles.sectionStack} aria-label="Structure académique">
          <div>
            <p className={styles.eyebrow}>STRUCTURE ACADÉMIQUE</p>
            <h2 className={styles.panelTitle}>Organisation des études</h2>
          </div>
          <AcademicStructureManager slug={DEMO_SLUG} role={role as "director" | "admin" | "registrar"} />
        </section>
        <section className={styles.sectionStack} aria-label="Frais scolaires">
          <div>
            <p className={styles.eyebrow}>FRAIS SCOLAIRES</p>
            <h2 className={styles.panelTitle}>Grilles de frais</h2>
          </div>
          <FeeManager slug={DEMO_SLUG} classes={classes} />
          {role === "director" || role === "admin" ? <PaymentMethodAdmin slug={DEMO_SLUG} role={role} /> : null}
          {role === "director" ? <ScholarshipDocuments slug={DEMO_SLUG} role={role} /> : null}
        </section>
        <section className={styles.sectionStack} aria-label="Présences">
          <div>
            <p className={styles.eyebrow}>SUIVI QUOTIDIEN</p>
            <h2 className={styles.panelTitle}>Suivi des présences</h2>
          </div>
          <AttendanceWorkspace slug={DEMO_SLUG} today={state.today} students={attendanceStudents} courses={attendanceCourses(false)} />
        </section>
      </div>
    );
  }

  function renderStaffScreen(role: SchoolRole): ReactNode {
    switch (screen) {
      case "dashboard":
        return renderDashboard(role);
      case "accounting":
        return renderAccounting(role);
      case "scolarite":
        return renderScolarite(role);
      case "school-life":
        return renderSchoolLife(role);
      case "classes":
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="STRUCTURE ACADÉMIQUE" title="Classes & cours" lead={`Gérez les classes, les enseignants et les emplois du temps de ${DEMO_SCHOOL_NAME}.`} />
            <AcademicStructureManager slug={DEMO_SLUG} role={role as "director" | "admin" | "registrar"} />
          </div>
        );
      case "attendance":
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="SUIVI QUOTIDIEN" title="Présences" lead={`Consultez l'historique et saisissez les présences de ${DEMO_SCHOOL_NAME}.`} />
            <AttendanceWorkspace
              slug={DEMO_SLUG}
              today={state.today}
              students={attendanceStudents}
              courses={attendanceCourses(role === "teacher")}
            />
          </div>
        );
      case "qr":
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="IDENTIFICATION DES ÉLÈVES" title="QR" lead="Consultez la liste des élèves et affichez leurs codes QR." />
            <QrWorkspace
              slug={DEMO_SLUG}
              classes={classes}
              qrImageSrc={localQrImageSrc}
              initialStudentId={ficheEleve?.id ?? null}
              initialSegment={ficheEleve?.segment}
              notesAvailable
            />
            <StudentImport slug={DEMO_SLUG} classes={classes} />
          </div>
        );
      case "reports":
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="ANALYSES ET EXPLOITATION DES DONNÉES" title="Rapports" lead="Indicateurs et exports de l'établissement (données fictives)." />
            {renderKpi(role)}
            <ReportsWorkspace
              slug={DEMO_SLUG}
              canAcademic={roleCanAccess(role, "academic_write")}
              canFinance={roleCanAccess(role, "finance_read")}
              initialDate={state.today}
            />
          </div>
        );
      case "support":
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="ASSISTANCE ET INCIDENTS" title="Support" lead="Demandes d'assistance et incidents (données fictives)." />
            <SupportWorkspace slug={DEMO_SLUG} canManage={role === "director" || role === "admin"} />
          </div>
        );
      case "admissions":
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="ADMISSIONS ET CANDIDATURES" title="Admissions" lead="Examinez les dossiers, vérifiez les pièces et consignez les décisions d'admission." />
            <AdmissionsWorkspace slug={DEMO_SLUG} role={role as "director" | "admin" | "admissions"} isDemo />
          </div>
        );
      case "academic-structure":
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="ORGANISATION UNIVERSITAIRE" title="Structure LMD" lead="Organisez les facultés, les départements, les formations, les années académiques et les maquettes pédagogiques." />
            <AcademicStructureWorkspace slug={DEMO_SLUG} />
          </div>
        );
      case "notifications":
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="CENTRE DE COMMUNICATION" title="Notifications" lead="Vos notifications et préférences (données fictives)." />
            <NotificationCenter />
          </div>
        );
      case "team":
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="ESPACE ADMINISTRATION" title="Équipe" lead="Comptes, rôles et invitations (données fictives)." />
            <TeamManager slug={DEMO_SLUG} actorRole={role === "admin" ? "admin" : "director"} embedded />
          </div>
        );
      case "settings":
      case "subscription":
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="ESPACE ÉTABLISSEMENT" title="Paramètres" lead="Touchez une ligne pour la modifier (données fictives)." />
            <SettingsHub
              slug={DEMO_SLUG}
              role={role}
              email={DEMO_ACTORS[role].email}
              initialData={buildDemoSettingsHubData(state)}
              demoMode
              initialSection={
                screen === "subscription" ? "licence" : settingsSection
              }
            />
          </div>
        );
      case "account":
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="ESPACE PERSONNEL" title="Mon compte" lead="Votre profil, votre mot de passe et vos notifications (données fictives)." />
            <AccountWorkspace
              slug={DEMO_SLUG}
              role={role}
              email={DEMO_ACTORS[role].email}
              schoolName={state.schoolProfile.name}
              locale={state.localization.locale}
              demoMode
            />
          </div>
        );
      case "grades": {
        const components: GradeGridComponent[] = (state.collections["assessment-components"] ?? []).map((component) => ({
          id: component.id,
          code: String(component.code),
          label: String(component.label),
          assessmentType: String(component.assessmentType),
          maxScore: Number(component.maxScore ?? 20),
          ueId: (component.ueId as string) ?? null,
          ecId: null,
          ueLabel: String(component.ueLabel ?? ""),
          rows: state.students
            .filter((student) => !student.archived_at)
            .slice(0, 8)
            .map((student) => ({
              enrollmentId: `demo1-enrollment-${student.id}`,
              studentName: studentName(state, student.id),
              existing: null,
            })),
        }));
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="GESTION ACADÉMIQUE" title="Saisie des notes" lead="Saisie, soumission, puis validation Scolarité (données fictives)." />
            <GradeEntryGrid slug={DEMO_SLUG} role={role} components={components} unavailable={false} />
          </div>
        );
      }
      case "sessions": {
        const assignments = state.courses.map((course) => ({
          id: `demo1-assignment-${course.id}`,
          label: `${String(course.nom)} · ${className(state, course.classe_id)}`,
        }));
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="GESTION ACADÉMIQUE" title="Séances" lead="Séances d'enseignement programmées (données fictives)." />
            <TeachingSessions
              slug={DEMO_SLUG}
              canManage={role !== "teacher"}
              assignments={assignments}
              initialSessions={state.teachingSessions as unknown as SessionRow[]}
              unavailable={false}
            />
          </div>
        );
      }
      case "timetable":
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="PLANNING" title="Emploi du temps" lead={`Classes, enseignants et salles de ${DEMO_SCHOOL_NAME} (données fictives).`} />
            <TimetableManager
              slug={DEMO_SLUG}
              canManage={roleCanAccess(role, "academic_write")}
              classes={state.classes.map((classe) => ({ id: classe.id, label: [classe.nom, classe.niveau].filter(Boolean).map(String).join(" — ") }))}
              teachers={state.teachers.map((teacher) => ({ id: teacher.id, label: [teacher.prenom, teacher.nom].filter(Boolean).map(String).join(" ") }))}
              rooms={[]}
              initialCourses={state.courses.map((course) => ({
                id: course.id,
                nom: String(course.nom),
                classe_id: String(course.classe_id),
                salle: (course.salle as string) ?? null,
                jour_semaine: Number(course.jour_semaine),
                heure_debut: String(course.heure_debut).slice(0, 5),
                heure_fin: String(course.heure_fin).slice(0, 5),
                enseignant: null,
                teacher_id: (course.teacher_id as string) ?? null,
              }))}
            />
          </div>
        );
      case "teachers-payroll":
        return (
          <div className={styles.page}>
            <PageHeader eyebrow="SALAIRE ENSEIGNANT" title="Calcul de salaire" lead={`Salaire des enseignants de ${DEMO_SCHOOL_NAME} à partir des heures validées (données fictives).`} />
            <TeacherPayrollWorkspace
              slug={DEMO_SLUG}
              today={state.today}
              canScan={role === "director" || role === "admin"}
            />
          </div>
        );
      default:
        return renderDashboard(role);
    }
  }

  return (
    <div className={barStyles.root} onClickCapture={onClickCapture}>
      <div className={barStyles.bar} role="navigation" aria-label="Sélecteur de rôle de la démo">
        <span className={barStyles.barLabel}>Démo UNIVIA</span>
        <span className={barStyles.barHint}>Même application, données fictives — changez de rôle pour voir l&apos;impact des actions.</span>
        <div className={barStyles.roles}>
          {ROLE_ORDER.map((role) => (
            <button
              key={role}
              type="button"
              aria-pressed={actor === role}
              className={`${barStyles.roleButton} ${actor === role ? barStyles.roleButtonActive : ""}`}
              onClick={() => switchActor(role)}
            >
              {DEMO_ACTORS[role].label}
            </button>
          ))}
          <button type="button" className={barStyles.resetButton} onClick={reset}>
            Réinitialiser
          </button>
        </div>
      </div>
      {!ready ? (
        <p className={barStyles.loading}>Chargement de la démo…</p>
      ) : actor === "student" ? (
        // Lecture seule (2026-12-23) : consultation du dossier, aucune
        // boîte d'actions — les demandes se font au guichet.
        <div key="student">
          <StudentPortal slug={DEMO_SLUG} />
        </div>
      ) : actor === "guardian" ? (
        // Lecture seule : le parent consulte les présences de son
        // enfant, sans aucun formulaire d'action.
        <div key="guardian">
          <GuardianMonthlyReports slug={DEMO_SLUG} />
          <ParentSpace slug={DEMO_SLUG} />
        </div>
      ) : actor === "candidate" ? (
        <div key="candidate">
          <CandidatePortal />
          <div className={barStyles.studentWrap}>
            <ActionInbox slug={DEMO_SLUG} actorRole="candidate" onChanged={bump} />
          </div>
        </div>
      ) : (
        <SchoolShell
          schoolName={DEMO_SCHOOL_NAME}
          slug={DEMO_SLUG}
          role={actor}
          email={DEMO_ACTORS[actor].email}
          currentPath={screenPath(screen)}
          onNavigate={onNavigate}
          pilotMode={false}
          demoMode
        >
          <div key={`${actor}:${screen}`}>{renderStaffScreen(actor)}</div>
        </SchoolShell>
      )}
    </div>
  );
}
