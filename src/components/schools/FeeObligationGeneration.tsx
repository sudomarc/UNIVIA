"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "@/components/dashboard/Management.module.css";
import {
  canGenerateFeeObligations,
  feeGenerationErrorLabel,
  feeScheduleTotals,
  type FeeObligationGenerationReport,
} from "@/lib/fee-schedule";

/**
 * Génération des obligations depuis la grille publiée (#312).
 *
 * Liste les grilles publiées du tenant et déclenche la génération
 * idempotente côté serveur : une obligation par ligne de grille et par
 * classe des inscriptions validées/actives, tarif figé, rejeu sans
 * doublon. Le rapport serveur (créées / déjà présentes / écartées) est
 * affiché tel quel, jamais recalculé côté client.
 */

type ScheduleItem = {
  id: string;
  libelle: string;
  category: "mandatory" | "optional";
  montant_gnf: number;
  echeance: string | null;
};

type Schedule = {
  id: string;
  version: number;
  status: "draft" | "published" | "archived";
  published_at: string | null;
  fee_schedule_items: ScheduleItem[] | null;
};

function money(value: number): string {
  return (
    new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) +
    " GNF"
  );
}

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    const error = new Error(feeGenerationErrorLabel(body.error ?? "erreur")) as Error & {
      code?: string;
      status?: number;
    };
    error.code = body.error;
    error.status = response.status;
    throw error;
  }
  return body as T;
}

export default function FeeObligationGeneration({
  slug,
  role,
}: {
  slug: string;
  role: string;
}) {
  const base = `/api/schools/${encodeURIComponent(slug)}/accounting/fee-schedules`;
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notDeployed, setNotDeployed] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [report, setReport] = useState<FeeObligationGenerationReport | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await readJson<{ fee_schedules: Schedule[] }>(
        await fetch(base, { credentials: "same-origin", cache: "no-store" })
      );
      setSchedules(
        result.fee_schedules.filter((schedule) => schedule.status === "published")
      );
      setNotDeployed(false);
      setPermissionDenied(false);
    } catch (cause) {
      const code = (cause as { code?: string }).code;
      const status = (cause as { status?: number }).status;
      if (code === "fonctionnalite_non_deployee" || status === 503) {
        setNotDeployed(true);
      }
      if (status === 403) setPermissionDenied(true);
      setError(
        cause instanceof Error ? cause.message : "Grilles de frais indisponibles."
      );
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  if (!canGenerateFeeObligations(role)) {
    return (
      <article className={styles.panel} aria-label="Génération des obligations">
        <h2 className={styles.panelTitle}>Obligations depuis la grille publiée</h2>
        <p role="alert" className={styles.error}>
          Accès refusé : la génération des obligations est réservée à la
          Direction, à l&apos;administration et à la comptabilité.
        </p>
      </article>
    );
  }

  async function generate(schedule: Schedule) {
    if (busyId) return;
    setBusyId(schedule.id);
    setError("");
    setReport(null);
    try {
      const result = await readJson<{ generation: FeeObligationGenerationReport }>(
        await fetch(`${base}/${encodeURIComponent(schedule.id)}/generate-obligations`, {
          method: "POST",
          credentials: "same-origin",
        })
      );
      setReport(result.generation);
    } catch (cause) {
      const code = (cause as { code?: string }).code;
      const status = (cause as { status?: number }).status;
      if (code === "fonctionnalite_non_deployee" || status === 503) {
        setNotDeployed(true);
      }
      if (status === 403) setPermissionDenied(true);
      setError(
        cause instanceof Error
          ? cause.message
          : "La génération des obligations a échoué."
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <article className={styles.panel} aria-label="Génération des obligations">
      <div className={styles.pagination}>
        <div>
          <h2 className={styles.panelTitle}>Obligations depuis la grille publiée</h2>
          <p className={styles.hint}>
            Génère une obligation par ligne de grille et par classe des
            inscriptions validées ou actives. Tarif figé à la génération ;
            relancer ne crée aucun doublon et ne modifie aucune obligation
            existante.
          </p>
        </div>
        <button
          type="button"
          className={styles.buttonSecondary}
          onClick={() => void load()}
          disabled={loading}
        >
          Actualiser
        </button>
      </div>

      {notDeployed ? (
        <p role="status" className={styles.hint}>
          Fonctionnalité non déployée : la migration de génération des
          obligations n&apos;est pas encore appliquée sur cet environnement.
        </p>
      ) : null}
      {permissionDenied ? (
        <p role="alert" className={styles.error}>
          Accès refusé : votre rôle ne permet pas de générer les obligations.
        </p>
      ) : null}
      {error && !notDeployed && !permissionDenied ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      {loading ? <p className={styles.hint}>Chargement des grilles publiées…</p> : null}

      {report ? (
        <p role="status" className={styles.success}>
          Rapport de génération (version {report.version}, {report.academic_year}) :{" "}
          {report.created_count} obligation(s) créée(s), {report.existing_count} déjà
          présente(s), {report.class_count} classe(s), {report.student_count}{" "}
          étudiant(s) concerné(s), {report.skipped_enrollment_count} inscription(s)
          écartée(s).
        </p>
      ) : null}

      {!loading && !notDeployed ? (
        <div className={styles.tableWrap} style={{ marginTop: 14 }}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Grille publiée</th>
                <th>Lignes</th>
                <th>Total par étudiant</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {schedules.map((schedule) => {
                const items = schedule.fee_schedule_items ?? [];
                const totals = feeScheduleTotals(items);
                return (
                  <tr key={schedule.id}>
                    <td>
                      <strong>Version {schedule.version}</strong>
                      <div className={styles.muted}>
                        {items.map((item) => item.libelle).join(" · ")}
                      </div>
                    </td>
                    <td>{items.length}</td>
                    <td>
                      {money(totals.total_gnf)}
                      <div className={styles.muted}>
                        dont obligatoire {money(totals.mandatory_gnf)}
                      </div>
                    </td>
                    <td>
                      <button
                        type="button"
                        className={styles.button}
                        disabled={busyId !== null}
                        onClick={() => void generate(schedule)}
                      >
                        {busyId === schedule.id
                          ? "Génération…"
                          : "Générer les obligations"}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!schedules.length ? (
                <tr>
                  <td colSpan={4} className={styles.empty}>
                    Aucune grille publiée. Publiez d&apos;abord une grille de frais
                    pour pouvoir générer ses obligations.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}
    </article>
  );
}
