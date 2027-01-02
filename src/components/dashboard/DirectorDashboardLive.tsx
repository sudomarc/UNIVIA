import Link from "next/link";
import type { DirectorDashboardSummary } from "@/lib/director-dashboard";
import {
  calculateRecordedAttendanceRate,
  countApplicationsInProgress,
  type DirectorApplicationCounts,
  type DirectorRecentActivity,
  type DirectorQuickAction,
} from "@/lib/director-dashboard-overview";
import type { SchoolFinanceDashboard } from "@/lib/school-finance-summary";
import DirectorGlobalSearch from "./DirectorGlobalSearch";
import styles from "./DirectorDashboardLive.module.css";

type Props = {
  slug: string;
  schoolName: string;
  date: string;
  isDemo: boolean;
  summary: DirectorDashboardSummary;
  applicationCounts: DirectorApplicationCounts | null;
  admissionsState: "available" | "disabled" | "unavailable";
  finance: SchoolFinanceDashboard | null;
  financeState: "available" | "disabled" | "unavailable";
  recentActivity: DirectorRecentActivity[] | null;
  quickActions: DirectorQuickAction[];
  searchEnabled: boolean;
};

function money(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
}

function formatDate(value: string, withTime = false): string {
  return new Intl.DateTimeFormat("fr-FR", {
    ...(withTime ? { dateStyle: "medium" as const, timeStyle: "short" as const } : { weekday: "long" as const, day: "numeric" as const, month: "long" as const, year: "numeric" as const }),
    timeZone: "Africa/Conakry",
  }).format(new Date(value));
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <article className={styles.metric}>
      <p className={styles.metricValue}>{value}</p>
      <p className={styles.metricLabel}>{label}</p>
    </article>
  );
}

function FinanceOverview({ finance, state }: {
  finance: SchoolFinanceDashboard | null;
  state: Props["financeState"];
}) {
  if (!finance) {
    return (
      <section className={styles.panel}>
        <header className={styles.panelHeader}>
          <div><h2 className={styles.panelTitle}>Situation financière</h2></div>
        </header>
        <p className={styles.empty}>{state === "disabled"
          ? "Finance non incluse dans le forfait."
          : "Finances indisponibles."}</p>
      </section>
    );
  }
  const max = Math.max(1, ...finance.trend.flatMap((row) => [row.collected, row.expenses]));
  const balance = finance.collected - finance.expenses;
  return (
    <section className={styles.panel} aria-labelledby="finance-title">
      <header className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle} id="finance-title">Situation financière</h2>
        </div>
      </header>
      <div className={styles.financeTotals}>
        <div><span>Encaissé</span><strong>{money(finance.collected)}</strong></div>
        <div><span>Dépensé</span><strong>{money(finance.expenses)}</strong></div>
        <div><span>Solde net</span><strong className={balance >= 0 ? styles.positive : styles.negative}>{money(balance)}</strong></div>
      </div>
      <div className={styles.legend}>
        <span><i className={styles.collectedDot} /> Encaissements</span>
        <span><i className={styles.expenseDot} /> Dépenses</span>
      </div>
      {finance.trend.length ? (
        <div className={styles.financeRows}>
          {finance.trend.map((row) => (
            <div className={styles.financeRow} key={row.key}>
              <span className={styles.month}>{row.label}</span>
              <div className={styles.financeBars}>
                <div className={styles.financeBarLine}>
                  <span className={styles.barLabel}>Entrées</span>
                  <span className={styles.barTrack} role="progressbar" aria-label={`Encaissements ${row.label}`} aria-valuemin={0} aria-valuemax={max} aria-valuenow={row.collected}>
                    <span className={styles.collectedBar} style={{ transform: `scaleX(${max ? row.collected / max : 0})` }} />
                  </span>
                  <strong>{money(row.collected)}</strong>
                </div>
                <div className={styles.financeBarLine}>
                  <span className={styles.barLabel}>Sorties</span>
                  <span className={styles.barTrack} role="progressbar" aria-label={`Dépenses ${row.label}`} aria-valuemin={0} aria-valuemax={max} aria-valuenow={row.expenses}>
                    <span className={styles.expenseBar} style={{ transform: `scaleX(${max ? row.expenses / max : 0})` }} />
                  </span>
                  <strong>{money(row.expenses)}</strong>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : <p className={styles.empty}>Aucun mouvement.</p>}
    </section>
  );
}

function PriorityTasks({ counts, state, slug, isDemo }: {
  counts: DirectorApplicationCounts | null;
  state: Props["admissionsState"];
  slug: string;
  isDemo: boolean;
}) {
  const tasks = counts ? [
    ...(counts.submitted > 0 ? [{ id: "submitted", title: "Examiner les candidatures", detail: `${counts.submitted.toLocaleString("fr-FR")} dossiers` }] : []),
    ...(counts.underReview > 0 ? [{ id: "review", title: "Finaliser l’examen", detail: `${counts.underReview.toLocaleString("fr-FR")} dossiers` }] : []),
    ...(counts.additionalDocsRequested > 0 ? [{ id: "documents", title: "Pièces complémentaires", detail: `${counts.additionalDocsRequested.toLocaleString("fr-FR")} dossiers` }] : []),
  ] : [];
  return (
    <section className={styles.panel} aria-labelledby="priority-title">
      <header className={styles.panelHeader}>
        <div><h2 className={styles.panelTitle} id="priority-title">Tâches prioritaires</h2></div>
        {counts ? <span className={styles.totalPill}>{countApplicationsInProgress(counts)} dossiers</span> : null}
      </header>
      {state === "disabled" ? <p className={styles.empty}>Le module Admissions n’est pas inclus dans le forfait actif.</p>
        : state === "unavailable" ? <p className={styles.empty}>Les données des admissions sont indisponibles actuellement.</p>
        : tasks.length === 0 ? <p className={styles.empty}>Aucune candidature ne nécessite actuellement une action de la direction.</p>
        : <div className={styles.priorityList}>{tasks.map((task) => (
          <Link className={styles.priorityItem} href={`/${slug}/admissions`} key={task.id} prefetch={!isDemo}>
            <span className={styles.priorityMarker} aria-hidden="true" />
            <span className={styles.priorityText}><strong>{task.title}</strong><small>{task.detail}</small></span>
            <span className={styles.arrow} aria-hidden="true">›</span>
          </Link>
        ))}</div>}
      {state === "available" ? <Link className={styles.panelLinkBottom} href={`/${slug}/admissions`} prefetch={!isDemo}>Toutes les admissions</Link> : null}
    </section>
  );
}

function RecentActivity({ rows }: { rows: DirectorRecentActivity[] | null }) {
  const actionLabel: Record<string, string> = { INSERT: "Création", UPDATE: "Modification", DELETE: "Suppression", INVITE: "Invitation", ROLE_CHANGE: "Changement de rôle", ACCOUNT_DISABLE: "Désactivation", ACCOUNT_ENABLE: "Réactivation" };
  const entityLabel: Record<string, string> = { students: "d’un dossier étudiant", classes: "d’une classe", courses: "d’un cours", teachers: "d’une fiche enseignant", applications: "d’une candidature", payments: "d’un règlement", expenses: "d’une dépense", fees: "d’une grille de frais", school_memberships: "d’un compte" };
  const actorLabel: Record<string, string> = { director: "Direction", admin: "Administration", registrar: "Scolarité", accountant: "Comptabilité", teacher: "Enseignant", admissions: "Admissions" };
  return (
    <section className={styles.panel} aria-labelledby="activity-title">
      <header className={styles.panelHeader}>
        <div><h2 className={styles.panelTitle} id="activity-title">Activité récente</h2></div>
      </header>
      {rows === null ? <p className={styles.empty}>Le journal d’activité est temporairement indisponible.</p>
        : rows.length === 0 ? <p className={styles.empty}>Aucune activité récente enregistrée.</p>
        : <div className={styles.activityList}>{rows.map((row) => (
          <article className={styles.activityItem} key={row.id}>
            <span className={styles.activityMarker} aria-hidden="true" />
            <div className={styles.activityMain}>
              <strong>{actionLabel[row.action] ?? "Mise à jour"} {entityLabel[row.entity_table] ?? "d’une ressource"}</strong>
              <span>{row.actor_role ? actorLabel[row.actor_role] ?? "Équipe" : "Équipe"}</span>
            </div>
            <time dateTime={row.created_at}>{formatDate(row.created_at, true)}</time>
          </article>
        ))}</div>}
    </section>
  );
}

export default function DirectorDashboardLive({
  slug, schoolName, date, isDemo, summary, applicationCounts, admissionsState,
  finance, financeState, recentActivity, quickActions, searchEnabled,
}: Props) {
  const attendanceRate = calculateRecordedAttendanceRate(summary);
  const applicationsInProgress = applicationCounts ? countApplicationsInProgress(applicationCounts) : null;
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Vue générale</h1>
          <p className={styles.subtitle}>{schoolName}</p>
        </div>
        <div className={styles.dateBlock}>
          <time dateTime={date}>{formatDate(date)}</time>
          {isDemo ? <span className={styles.demoLabel}>Démo</span> : null}
        </div>
      </header>

      <DirectorGlobalSearch slug={slug} enabled={searchEnabled} />

      <PriorityTasks counts={applicationCounts} state={admissionsState} slug={slug} isDemo={isDemo} />

      <section className={styles.metrics} aria-label="Indicateurs de direction">
        <MetricCard label="Étudiants" value={summary.activeStudents.toLocaleString("fr-FR")} />
        <MetricCard label="Dossiers en cours" value={applicationsInProgress === null ? "—" : applicationsInProgress.toLocaleString("fr-FR")} />
        <MetricCard label="Présence" value={attendanceRate === null ? "—" : `${attendanceRate} %`} />
        <MetricCard label="Solde net" value={finance ? money(finance.collected - finance.expenses) : "—"} />
      </section>

      <div className={styles.commandGrid}>
        <FinanceOverview finance={finance} state={financeState} />
        <section className={styles.panel} aria-labelledby="quick-actions-title">
          <header className={styles.panelHeader}>
            <div><h2 className={styles.panelTitle} id="quick-actions-title">Actions rapides</h2></div>
          </header>
          {quickActions.length
            ? <div className={styles.quickActions}>{quickActions.map((action) => (
              <Link className={styles.quickAction} href={action.href} key={action.href} prefetch={!isDemo}>
                <span><strong>{action.label}</strong></span>
                <span className={styles.arrow} aria-hidden="true">›</span>
              </Link>
            ))}</div>
            : <p className={styles.empty}>Aucune action disponible.</p>}
        </section>
      </div>

      <RecentActivity rows={recentActivity} />
    </div>
  );
}
