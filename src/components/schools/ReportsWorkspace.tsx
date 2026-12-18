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

function money(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
}

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (body as { error?: string }).error ?? "erreur";
    const labels: Record<string, string> = {
      permission_presence_requise: "Votre rôle ne permet pas d'exporter les présences.",
      permission_finance_requise: "Votre rôle ne permet pas de consulter les données financières.",
      erreur_base: "Les données du rapport sont indisponibles.",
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

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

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
          permission_presence_requise: "Votre rôle ne permet pas d'exporter les présences.",
          date_invalide: "La date sélectionnée est invalide.",
          erreur_base: "Les données de présence sont indisponibles.",
        };
        throw new Error(labels[body.error ?? ""] ?? "L'export des présences a échoué.");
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
      setNotice("Export des présences téléchargé.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "L'export des présences a échoué.");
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
              <article className={styles.metric}><span className={styles.metricLabel}>Étudiants actifs</span><strong className={styles.metricValue}>{new Intl.NumberFormat("fr-FR").format(overview.metrics.students)}</strong></article>
              <article className={styles.metric}><span className={styles.metricLabel}>Classes actives</span><strong className={styles.metricValue}>{new Intl.NumberFormat("fr-FR").format(overview.metrics.classes)}</strong></article>
              <article className={styles.metric}><span className={styles.metricLabel}>Enseignants actifs</span><strong className={styles.metricValue}>{new Intl.NumberFormat("fr-FR").format(overview.metrics.teachers)}</strong></article>
            </div>
          ) : null}

          {canFinance && overview.finance ? (
            <div className={styles.metrics}>
              <article className={styles.metric}><span className={styles.metricLabel}>Encaissements</span><strong className={styles.metricValue}>{money(overview.finance.collected)}</strong></article>
              <article className={styles.metric}><span className={styles.metricLabel}>Dépenses</span><strong className={styles.metricValue}>{money(overview.finance.expenses)}</strong></article>
              <article className={styles.metric}><span className={styles.metricLabel}>Solde net</span><strong className={styles.metricValue}>{money(overview.finance.collected - overview.finance.expenses)}</strong><span className={styles.metricHint}>{new Intl.NumberFormat("fr-FR").format(overview.finance.paymentsCount)} règlements</span></article>
            </div>
          ) : null}
        </div>
      ) : null}

      {canAcademic ? (
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div><h2 className={styles.panelTitle}>Présences du jour</h2></div>
          </div>
          <div className={styles.panelBody}>
            <div className={styles.toolbar}>
              <label className={styles.field}>Journée
                <input className={styles.input} type="date" value={date} onChange={(event) => setDate(event.target.value)} max={initialDate} />
              </label>
              <button type="button" className={styles.button} onClick={() => void exportAttendance()} disabled={exporting || !date}>
                {exporting ? "Préparation…" : "Exporter en CSV"}
              </button>
            </div>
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
            ["Présences quotidiennes", canAcademic, ""],
            ["Recettes et dépenses", canFinance, ""],
            ["Résultats et taux de réussite", false, ""],
            ["Admissions par programme", false, ""],
            ["Paie des enseignants", false, ""],
            ["Exports PDF", false, ""],
          ].map(([title, available]) => (
            <div className={styles.moduleRow} key={String(title)}>
              <strong>{title}</strong>
              <span className={available ? styles.statusSuccess : styles.status}>{available ? "Disponible" : "Bientôt"}</span>
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}
