"use client";

import { useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { EmptyState } from "@/components/ui/EmptyState";
import {
  PROGRESSION_OUTCOMES,
  type ProgressionOutcome,
} from "@/lib/progression";
import {
  PROGRESSION_OUTCOME_LABELS,
  PROGRESSION_REASON_LABELS,
  cohortProposal,
  defaultCohortOutcome,
  progressionCohortErrorLabel,
  validateCohortDecision,
  type ProgressionCohortRow,
} from "@/lib/progression-cohort";

/**
 * Écran cohorte de progression (#189) : propositions dérivées du
 * résultat validé et de sa règle institutionnelle active, révisables
 * par la Scolarité/le jury. Sans règle validée, aucune proposition
 * automatique ; tout écart est une décision manuelle motivée et
 * tracée. L'API `student-progressions` revérifie tout côté serveur.
 */

export default function ProgressionCohort({
  slug,
  rows: initialRows,
  unavailable,
}: {
  slug: string;
  rows: ProgressionCohortRow[];
  unavailable: boolean;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<ProgressionCohortRow[]>(initialRows);
  const [outcomes, setOutcomes] = useState<Record<string, ProgressionOutcome | "">>(
    () =>
      Object.fromEntries(
        initialRows.map((row) => [row.resultId, defaultCohortOutcome(row)])
      )
  );
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(25);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [notDeployed, setNotDeployed] = useState(unavailable);

  async function decide(row: ProgressionCohortRow) {
    const outcome = outcomes[row.resultId] ?? "";
    const reason = reasons[row.resultId] ?? "";
    const validation = validateCohortDecision({ row, outcome, reason });
    if (!validation.ok) {
      setError(`${row.studentName} : ${progressionCohortErrorLabel(validation.error)}`);
      return;
    }
    setBusyId(row.resultId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/schools/${encodeURIComponent(slug)}/student-progressions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          cache: "no-store",
          body: JSON.stringify({
            path_id: row.pathId,
            academic_year_id: row.academicYearId,
            outcome,
            result_id: row.resultId,
            ...(reason.trim()
              ? { decision_reason: reason.trim(), notes: reason.trim() }
              : {}),
          }),
        }
      );
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        const code = body.error ?? "erreur";
        if (response.status === 403) setPermissionDenied(true);
        if (response.status === 503) setNotDeployed(true);
        if (code === "decision_deja_enregistree") router.refresh();
        setError(`${row.studentName} : ${progressionCohortErrorLabel(code)}`);
        return;
      }
      setRows((current) =>
        current.map((entry) =>
          entry.resultId === row.resultId
            ? { ...entry, decidedOutcome: outcome as ProgressionOutcome }
            : entry
        )
      );
      setNotice(
        `Progression enregistrée pour ${row.studentName} : ${
          PROGRESSION_OUTCOME_LABELS[outcome as ProgressionOutcome]
        }${validation.isManual ? " (décision manuelle motivée)" : ""}.`
      );
      router.refresh();
    } catch {
      setError("Réseau indisponible. La décision n'a pas été envoyée, réessaie.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className={styles.manager} aria-label="Cohorte de progression">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Progression</h2>
          <p className={styles.lead}>{rows.length} décision{rows.length > 1 ? "s" : ""} en attente</p>
        </div>
      </div>
      {permissionDenied ? (
        <p role="alert" className={styles.error}>
          Accès refusé pour ton rôle sur cette décision.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className={styles.success}>
          {notice}
        </p>
      ) : null}

      {notDeployed ? (
        <div className={styles.panel}><EmptyState title="Fonctionnalité non déployée" description="La progression n'est pas encore activée." /></div>
      ) : rows.length === 0 ? (
        <div className={styles.panel}><EmptyState title="Rien à décider" description="Aucun résultat en attente de décision." /></div>
      ) : (
        <div className={styles.panel}><div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Étudiant</th>
                <th>Résultat source</th>
                <th>Proposition</th>
                <th>Décision</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, visibleCount).map((row, index) => {
                const proposal = cohortProposal(row);
                const outcome = outcomes[row.resultId] ?? "";
                const isDeviation =
                  proposal.state !== "proposition" || proposal.outcome !== outcome;
                return (
                  <tr key={row.resultId} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                    <td>{row.studentName}</td>
                    <td>
                      {row.resultStatus === "published" ? "Publié" : "Validé"}
                      {row.resultDecision
                        ? ` · ${PROGRESSION_OUTCOME_LABELS[row.resultDecision as ProgressionOutcome] ?? row.resultDecision}`
                        : " · décision absente"}
                      {row.creditsEarned !== null
                        ? ` · ${row.creditsEarned} crédits`
                        : ""}
                      {row.repeatCount > 0
                        ? ` · ${row.repeatCount} redoublement(s) passé(s)`
                        : ""}
                    </td>
                    <td>
                      {proposal.state === "proposition" ? (
                        <>
                          {PROGRESSION_OUTCOME_LABELS[proposal.outcome]}
                          {proposal.makeup_eligible
                            ? " · rattrapage éligible"
                            : ""}
                          <div className={styles.hint}>
                            {proposal.reasons
                              .map((reason) => PROGRESSION_REASON_LABELS[reason] ?? reason)
                              .join(" · ")}
                          </div>
                        </>
                      ) : (
                        <>
                          Décision manuelle requise
                          <div className={styles.hint}>
                            {proposal.reasons
                              .map((reason) => PROGRESSION_REASON_LABELS[reason] ?? reason)
                              .join(" · ")}
                          </div>
                        </>
                      )}
                    </td>
                    <td>
                      {row.decidedOutcome ? (
                        <span>
                          Décidé : {PROGRESSION_OUTCOME_LABELS[row.decidedOutcome]}
                        </span>
                      ) : !row.pathId ? (
                        <span className={styles.hint}>
                          Aucun parcours académique rattaché : décision
                          impossible en l’état.
                        </span>
                      ) : (
                        <div className={styles.actions}>
                          <label className={styles.field}>
                            Décision
                            <select
                              className={styles.select}
                              value={outcome}
                              disabled={busyId !== null}
                              onChange={(event) =>
                                setOutcomes((current) => ({
                                  ...current,
                                  [row.resultId]: event.target
                                    .value as ProgressionOutcome,
                                }))
                              }
                            >
                              <option value="">Choisir…</option>
                              {PROGRESSION_OUTCOMES.map((entry) => (
                                <option key={entry} value={entry}>
                                  {PROGRESSION_OUTCOME_LABELS[entry]}
                                </option>
                              ))}
                            </select>
                          </label>
                          {isDeviation ? (
                            <label className={styles.field}>
                              Motif de la décision manuelle (obligatoire)
                              <input
                                className={styles.input}
                                maxLength={1000}
                                value={reasons[row.resultId] ?? ""}
                                disabled={busyId !== null}
                                onChange={(event) =>
                                  setReasons((current) => ({
                                    ...current,
                                    [row.resultId]: event.target.value,
                                  }))
                                }
                                placeholder="Motif tracé dans l'historique"
                              />
                            </label>
                          ) : null}
                          <button
                            type="button"
                            className={styles.button}
                            disabled={busyId !== null}
                            onClick={() => void decide(row)}
                          >
                            {busyId === row.resultId
                              ? "Enregistrement…"
                              : "Décider"}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div></div>
      )}
      {rows.length > visibleCount ? (
        <div className={styles.pagination}>
          <span className={styles.hint}>{visibleCount} sur {rows.length}</span>
          <button type="button" className={styles.buttonSecondary} onClick={() => setVisibleCount((value) => value + 25)}>Afficher plus</button>
        </div>
      ) : null}
    </section>
  );
}
