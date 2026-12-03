"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "@/components/dashboard/Management.module.css";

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
      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      {notice ? <p role="status" className={styles.success}>{notice}</p> : null}
      {loading ? <article className={styles.panel}><p className={styles.empty}>Chargement des indicateurs disponibles…</p></article> : null}

      {!loading && overview ? (
        <div className={styles.manager}>
          {canAcademic && overview.metrics ? (
            <section className={styles.panel}>
              <div className={styles.pagination}>
                <div><h2 className={styles.panelTitle}>Synthèse académique</h2><p className={styles.hint}>Effectifs et ressources actifs de l&apos;établissement.</p></div>
                <span className={styles.status}>Données réelles</span>
              </div>
              <div className={styles.editorGrid} style={{ marginTop: 14 }}>
                <div><span className={styles.muted}>Étudiants actifs</span><strong className={styles.planQuotaValue}>{new Intl.NumberFormat("fr-FR").format(overview.metrics.students)}</strong></div>
                <div><span className={styles.muted}>Classes actives</span><strong className={styles.planQuotaValue}>{new Intl.NumberFormat("fr-FR").format(overview.metrics.classes)}</strong></div>
                <div><span className={styles.muted}>Enseignants actifs</span><strong className={styles.planQuotaValue}>{new Intl.NumberFormat("fr-FR").format(overview.metrics.teachers)}</strong></div>
              </div>
            </section>
          ) : null}

          {canFinance && overview.finance ? (
            <section className={styles.panel}>
              <div className={styles.pagination}>
                <div><h2 className={styles.panelTitle}>Synthèse financière</h2><p className={styles.hint}>Totaux consolidés fournis par le backend.</p></div>
                <span className={styles.status}>Données réelles</span>
              </div>
              <div className={styles.editorGrid} style={{ marginTop: 14 }}>
                <div><span className={styles.muted}>Encaissements</span><strong className={styles.planQuotaValue}>{money(overview.finance.collected)}</strong></div>
                <div><span className={styles.muted}>Dépenses</span><strong className={styles.planQuotaValue}>{money(overview.finance.expenses)}</strong></div>
                <div><span className={styles.muted}>Règlements comptés</span><strong className={styles.planQuotaValue}>{new Intl.NumberFormat("fr-FR").format(overview.finance.paymentsCount)}</strong></div>
              </div>
              <p className={styles.hint} style={{ marginTop: 12 }}>Le solde calculé n&apos;est pas assimilé aux créances ou aux impayés.</p>
              <div style={{ marginTop: 12 }}>
                <strong>Solde net calculé</strong>
                <div className={styles.planQuotaValue}>{money(overview.finance.collected - overview.finance.expenses)}</div>
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {canAcademic ? (
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div><h2 className={styles.panelTitle}>Exporter les présences</h2><p className={styles.panelHint}>Téléchargez le registre des pointages de la journée sélectionnée au format CSV.</p></div>
          </div>
          <div className={styles.panelBody}>
            <div className={styles.toolbar}>
              <label className={styles.field}>Journée
                <input className={styles.input} type="date" value={date} onChange={(event) => setDate(event.target.value)} max={initialDate} />
              </label>
              <button type="button" className={styles.button} onClick={() => void exportAttendance()} disabled={exporting || !date}>
                {exporting ? "Préparation…" : "Télécharger le CSV"}
              </button>
            </div>
          </div>
        </section>
      ) : null}

      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div><h2 className={styles.panelTitle}>Catalogue des rapports</h2><p className={styles.panelHint}>Les rapports sans source de données dédiée ne sont pas calculés artificiellement.</p></div>
        </div>
        <div className={styles.moduleList}>
          {[
            ["Effectifs et organisation académique", canAcademic, "Indicateurs actifs disponibles."],
            ["Présences quotidiennes", canAcademic, "Export CSV disponible par date."],
            ["Recettes et dépenses", canFinance, "Totaux consolidés disponibles."],
            ["Résultats et taux de réussite", false, "Aucune API de notes / résultats n'est actuellement exposée."],
            ["Admissions par programme", false, "Le workflow admissions existe ; les rapports agrégés ne sont pas exposés."],
            ["Paie et activités des enseignants", false, "Les données de paie ne sont pas disponibles dans une API de reporting dédiée."],
            ["Exports PDF personnalisés", false, "Le backend ne fournit pas encore de générateur PDF pour ces rapports."],
          ].map(([title, available, description]) => (
            <div className={styles.moduleRow} key={String(title)}>
              <div>
                <strong>{title}</strong>
                <p className={styles.hint}>{description}</p>
              </div>
              <span className={available ? styles.statusSuccess : styles.statusWarning}>{available ? "Disponible" : "À développer"}</span>
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}
