"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";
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
      <section className={styles.manager} aria-label="Génération des obligations">
        <div className={styles.pageHeader}><div className={styles.pageIntro}><h2 className={styles.title}>Obligations</h2></div></div>
        <p role="alert" className={styles.error}>Accès réservé à la Direction, à l&apos;administration et à la comptabilité.</p>
      </section>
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
    <section className={styles.manager} aria-label="Génération des obligations">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Obligations</h2>
          <p className={styles.lead}>Depuis la grille publiée, sans doublon</p>
        </div>
        <div className={styles.headerActions}>
          <ActionMenu label="Plus d'actions" items={[{ label: "Actualiser", disabled: loading, onSelect: () => void load() }]} />
        </div>
      </div>
      {notDeployed ? (
        <div className={styles.panel}><EmptyState title="Fonctionnalité non déployée" description="La génération d'obligations n'est pas encore activée." /></div>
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
      {loading ? <div className={styles.panel}><div className={styles.skeletonList} aria-hidden="true"><div className={styles.skeletonRow}><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div></div></div> : null}

      {report ? (
        <p role="status" className={styles.success}>
          Rapport de génération : {report.created_count} obligation{report.created_count > 1 ? "s" : ""} créée{report.created_count > 1 ? "s" : ""} · {report.existing_count} déjà présente{report.existing_count > 1 ? "s" : ""} · {report.student_count} étudiant{report.student_count > 1 ? "s" : ""}
        </p>
      ) : null}

      {!loading && !notDeployed ? (
        <div className={styles.panel}><div className={styles.tableWrap}>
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
                          : "Générer"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!schedules.length ? <EmptyState title="Aucune grille publiée" description="Publiez d'abord une grille de frais." /> : null}
        </div>
      ) : null}
    </section>
  );
}
