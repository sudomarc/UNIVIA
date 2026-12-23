"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";

type Overview = {
  school: { name: string; slug: string; isDemo: boolean };
  role: string;
  capabilities: { academicWrite: boolean; financeRead: boolean; teacherWorkspace: boolean };
  metrics: { students: number; classes: number; teachers: number } | null;
  finance: { collected: number; expenses: number; paymentsCount: number } | null;
};

type FinanceMonthlyReport = {
  id: string;
  month: string;
  collected_count: number;
  collected_amount_gnf: number;
  pending_count: number;
  pending_amount_gnf: number;
  rejected_count: number;
  rejected_amount_gnf: number;
  digital_collected_count: number;
  digital_collected_amount_gnf: number;
  digital_reference_count: number;
  overdue_count: number;
  overdue_amount_gnf: number;
  transaction_count: number;
  generated_at: string;
};

function money(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
}

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (body as { error?: string }).error ?? "erreur";
    const labels: Record<string, string> = {
      permission_presence_requise: "Votre r��le ne permet pas d'exporter les prǸsences.",
      permission_finance_requise: "Votre r��le ne permet pas de consulter les donnǸes financi��res.",
      erreur_base: "Les donnǸes du rapport sont indisponibles.",
    };
    throw new Error(labels[code] ?? "Impossible de charger le rapport.");
  }
  return body as T;
}

export default function ReportsWorkspace({
  slug,
  canAcademic,
  canFinance,
  initialDate,
}: {
  slug: string;
  canAcademic: boolean;
  canFinance: boolean;
  initialDate: string;
}) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [date, setDate] = useState(initialDate);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [financeReports, setFinanceReports] = useState<FinanceMonthlyReport[]>([]);
  const [financeReportsError, setFinanceReportsError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await readJson<Overview>(
        await fetch(`/api/schools/${encodeURIComponent(slug)}/overview`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setOverview(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de charger les indicateurs.");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  const loadFinanceReports = useCallback(async () => {
    if (!canFinance) return;
    setFinanceReportsError("");
    try {
      const result = await readJson<{ reports: FinanceMonthlyReport[] }>(
        await fetch(`/api/schools/${encodeURIComponent(slug)}/reports/finance-monthly`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setFinanceReports(result.reports ?? []);
    } catch (cause) {
      setFinanceReportsError(cause instanceof Error ? cause.message : "Rapport financier mensuel indisponible.");
    }
  }, [canFinance, slug]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); void loadFinanceReports(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load, loadFinanceReports]);

  async function exportAttendance() {
    if (!date || exporting) return;
    setExporting(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/schools/${encodeURIComponent(slug)}/attendance/export?date=${encodeURIComponent(date)}`,
        { credentials: "same-origin", cache: "no-store" }
      );
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string };
        const labels: Record<string, string> = {
          permission_presence_requise: "Votre r��le ne permet pas d'exporter les prǸsences.",
          date_invalide: "La date sǸlectionnǸe est invalide.",
          erreur_base: "Les donnǸes de prǸsence sont indisponibles.",
        };
        throw new Error(labels[body.error ?? ""] ?? "L'export des prǸsences a ǸchouǸ.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `presences-${date}.csv`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setNotice("Export des prǸsences tǸlǸchargǸ.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "L'export des prǸsences a ǸchouǸ.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className={styles.manager} aria-label="Rapports et analyses">
      <div className={styles.pageHeader}><div className={styles.pageIntro}><h2 className={styles.title}>Rapports</h2></div></div>
      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      {notice ? <p role="status" className={styles.success}>{notice}</p> : null}
      {loading ? (
        <div className={styles.metrics} aria-hidden="true">
          {[0, 1, 2].map((row) => (
            <div key={row} className={styles.metric}><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
          ))}
        </div>
      ) : null}

      {!loading && overview ? (
        <div className={styles.manager}>
          {canAcademic && overview.metrics ? (
            <div className={styles.metrics}>
              <article className={styles.metric}><span className={styles.metricLabel}>�%tudiants actifs</span><strong className={styles.metricValue}>{new Intl.NumberFormat("fr-FR").format(overview.metrics.students)}</strong></article>
              <article className={styles.metric}><span className={styles.metricLabel}>Classes actives</span><strong className={styles.metricValue}>{new Intl.NumberFormat("fr-FR").format(overview.metrics.classes)}</strong></article>
              <article className={styles.metric}><span className={styles.metricLabel}>Enseignants actifs</span><strong className={styles.metricValue}>{new Intl.NumberFormat("fr-FR").format(overview.metrics.teachers)}</strong></article>
            </div>
          ) : null}

          {canFinance && overview.finance ? (
            <div className={styles.metrics}>
              <article className={styles.metric}><span className={styles.metricLabel}>Encaissements</span><strong className={styles.metricValue}>{money(overview.finance.collected)}</strong></article>
              <article className={styles.metric}><span className={styles.metricLabel}>DǸpenses</span><strong className={styles.metricValue}>{money(overview.finance.expenses)}</strong></article>
              <article className={styles.metric}><span className={styles.metricLabel}>Solde net</span><strong className={styles.metricValue}>{money(overview.finance.collected - overview.finance.expenses)}</strong><span className={styles.metricHint}>{new Intl.NumberFormat("fr-FR").format(overview.finance.paymentsCount)} r��glements</span></article>
            </div>
          ) : null}
        </div>
      ) : null}

      {canAcademic ? (
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div><h2 className={styles.panelTitle}>PrǸsences du jour</h2></div>
          </div>
          <div className={styles.panelBody}>
            <div className={styles.toolbar}>
              <label className={styles.field}>JournǸe
                <input className={styles.input} type="date" value={date} onChange={(event) => setDate(event.target.value)} max={initialDate} />
              </label>
              <button type="button" className={styles.button} onClick={() => void exportAttendance()} disabled={exporting || !date}>
                {exporting ? "PrǸparation�?�" : "Exporter en CSV"}
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {canFinance ? (
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div><h2 className={styles.panelTitle}>Rapport financier mensuel automatique</h2><p className={styles.panelHint}>Encaissements, paiements numériques, en attente et arriérés sur les mois clos.</p></div>
          </div>
          <div className={styles.panelBody}>
            {financeReportsError ? <p role="alert" className={styles.error}>{financeReportsError}</p> : null}
            {financeReports.length === 0 ? <p className={styles.empty}>Aucun rapport financier mensuel généré pour le moment.</p> : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead><tr><th>Mois</th><th>Transactions</th><th>Encaissés</th><th>Numériques reçus</th><th>En attente</th><th>Arriérés</th></tr></thead>
                  <tbody>
                    {financeReports.map((report) => (
                      <tr key={report.id}>
                        <td>{report.month}</td>
                        <td>{report.transaction_count}</td>
                        <td>{money(report.collected_amount_gnf)} ({report.collected_count})</td>
                        <td>{money(report.digital_collected_amount_gnf)} ({report.digital_collected_count})</td>
                        <td>{money(report.pending_amount_gnf)} ({report.pending_count})</td>
                        <td>{money(report.overdue_amount_gnf)} ({report.overdue_count})</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      ) : null}

      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div><h2 className={styles.panelTitle}>Tous les rapports</h2></div>
        </div>
        <div className={styles.moduleList}>
          {[
            ["Effectifs", canAcademic, ""],
            ["PrǸsences quotidiennes", canAcademic, ""],
            ["Recettes et dǸpenses", canFinance, ""],
            ["Rapport financier mensuel automatique", canFinance, ""],
            ["RǸsultats et taux de rǸussite", false, ""],
            ["Admissions par programme", false, ""],
            ["Paie des enseignants", false, ""],
            ["Exports PDF", false, ""],
          ].map(([title, available]) => (
            <div className={styles.moduleRow} key={String(title)}>
              <strong>{title}</strong>
              <span className={available ? styles.statusSuccess : styles.status}>{available ? "Disponible" : "Bient��t"}</span>
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}
