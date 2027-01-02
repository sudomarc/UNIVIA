"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { GRADE_STATES, type GradeState } from "@/lib/grade-lifecycle";
import {
  ASSESSMENT_TYPE_LABELS,
  GRADE_STATE_LABELS,
  GRADE_STATUS_LABELS,
  draftFromExisting,
  gradeEntryErrorLabel,
  isGradeRowChanged,
  validateGradeRow,
  type GradeComponentOption,
  type GradeGridRow,
  type GradeRowDraft,
} from "@/lib/grade-entry";

/**
 * Grille de saisie des notes (#185) : une évaluation, ses étudiants
 * inscrits, états absence/dispense/manquante explicites. Brouillon et
 * soumission sont séparés de la validation (Scolarité/Direction, écran
 * #201) : une note soumise n'est jamais officielle par simple saisie.
 * Chaque ligne passe par l'API tenant `student-grades`, qui revérifie
 * rôle, affectation active couvrant la date et barème côté serveur.
 */

export type GradeGridComponent = GradeComponentOption & {
  rows: GradeGridRow[];
};

type SaveStatus = "draft" | "submitted";

export default function GradeEntryGrid({
  slug,
  role,
  components,
  unavailable,
}: {
  slug: string;
  role: string;
  components: GradeGridComponent[];
  /** Tables d'évaluation non déployées sur cet environnement. */
  unavailable: boolean;
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(components[0]?.id ?? "");
  const [rowsByComponent, setRowsByComponent] = useState<
    Record<string, GradeGridRow[]>
  >(() =>
    Object.fromEntries(components.map((component) => [component.id, component.rows]))
  );
  const [drafts, setDrafts] = useState<Record<string, GradeRowDraft>>(() => {
    const initial: Record<string, GradeRowDraft> = {};
    for (const component of components) {
      for (const row of component.rows) {
        initial[`${component.id}:${row.enrollmentId}`] = draftFromExisting(row.existing);
      }
    }
    return initial;
  });
  const [busy, setBusy] = useState<SaveStatus | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [notDeployed, setNotDeployed] = useState(unavailable);

  const component = components.find((entry) => entry.id === selectedId) ?? null;
  const rows = useMemo(
    () => (component ? (rowsByComponent[component.id] ?? []) : []),
    [component, rowsByComponent]
  );
  const changedRows = useMemo(
    () =>
      component
        ? rows.filter((row) =>
            isGradeRowChanged(
              row.existing,
              drafts[`${component.id}:${row.enrollmentId}`] ??
                draftFromExisting(row.existing)
            )
          )
        : [],
    [component, rows, drafts]
  );

  function updateDraft(row: GradeGridRow, patch: Partial<GradeRowDraft>) {
    if (!component) return;
    const key = `${component.id}:${row.enrollmentId}`;
    setDrafts((current) => ({
      ...current,
      [key]: { ...(current[key] ?? draftFromExisting(row.existing)), ...patch },
    }));
  }

  async function save(status: SaveStatus) {
    if (!component || changedRows.length === 0) return;
    setError("");
    setNotice("");
    // Validation locale avec les mêmes règles que le serveur.
    for (const row of changedRows) {
      const draft =
        drafts[`${component.id}:${row.enrollmentId}`] ??
        draftFromExisting(row.existing);
      const validation = validateGradeRow({
        draft,
        maxScore: component.maxScore,
        existingStatus: row.existing?.status ?? null,
      });
      if (!validation.ok) {
        setError(`${row.studentName} : ${gradeEntryErrorLabel(validation.error)}`);
        return;
      }
    }

    setBusy(status);
    let saved = 0;
    const failures: string[] = [];
    try {
      for (const row of changedRows) {
        const draft =
          drafts[`${component.id}:${row.enrollmentId}`] ??
          draftFromExisting(row.existing);
        const validation = validateGradeRow({
          draft,
          maxScore: component.maxScore,
          existingStatus: row.existing?.status ?? null,
        });
        if (!validation.ok) continue;
        const needsCorrection =
          row.existing?.status === "validated" ||
          row.existing?.status === "published";
        try {
          const response = await fetch(
            `/api/schools/${encodeURIComponent(slug)}/student-grades`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "same-origin",
              cache: "no-store",
              body: JSON.stringify({
                assessment_component_id: component.id,
                pedagogical_enrollment_id: row.enrollmentId,
                grade_state: draft.gradeState,
                score: validation.score,
                status: needsCorrection ? "submitted" : status,
                ...(draft.correctionReason.trim()
                  ? {
                      correction_reason: draft.correctionReason.trim(),
                      // Chemin explicite post-publication (#185) : le
                      // serveur n'applique le verrou renforcé que si un
                      // résultat publié existe réellement.
                      post_publication_correction: true,
                    }
                  : {}),
              }),
            }
          );
          const body = (await response.json().catch(() => ({}))) as {
            error?: string;
          };
          if (!response.ok) {
            const code = body.error ?? "erreur";
            if (response.status === 403) setPermissionDenied(true);
            if (response.status === 503) setNotDeployed(true);
            failures.push(`${row.studentName} : ${gradeEntryErrorLabel(code)}`);
            continue;
          }
          saved += 1;
          setRowsByComponent((current) => ({
            ...current,
            [component.id]: (current[component.id] ?? []).map((entry) =>
              entry.enrollmentId === row.enrollmentId
                ? {
                    ...entry,
                    existing: {
                      score: validation.score,
                      gradeState: draft.gradeState,
                      status: needsCorrection ? "submitted" : status,
                      revision: (entry.existing?.revision ?? 0) + 1,
                    },
                  }
                : entry
            ),
          }));
        } catch {
          failures.push(
            `${row.studentName} : réseau indisponible, saisie non envoyée.`
          );
        }
      }
    } finally {
      setBusy(null);
    }
    if (saved > 0) {
      setNotice(
        status === "draft"
          ? `${saved} note(s) enregistrée(s) en brouillon. La validation reste à la Scolarité.`
          : `${saved} note(s) soumise(s) à validation. Elles ne sont pas officielles avant validation Scolarité/Direction.`
      );
      router.refresh();
    }
    if (failures.length > 0) setError(failures.join(" "));
  }

  if (notDeployed) {
    return (
      <section className={styles.manager} aria-label="Grille de saisie des notes">
        <div className={styles.pageHeader}><div className={styles.pageIntro}><h2 className={styles.title}>Notes</h2></div></div>
        <div className={styles.panel}><EmptyState title="Fonctionnalité non déployée" description="La saisie des notes n'est pas encore activée sur cet environnement." /></div>
      </section>
    );
  }

  return (
    <section className={styles.manager} aria-label="Grille de saisie des notes">
      <div className={styles.pageHeader}><div className={styles.pageIntro}><h2 className={styles.title}>Notes</h2></div></div>
      {permissionDenied ? (
        <p role="alert" className={styles.error}>
          Accès refusé : cette saisie est hors de ton périmètre autorisé.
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

      {components.length === 0 ? (
        <div className={styles.panel}><EmptyState title="Aucune évaluation" description={role === "teacher" ? "Rien à saisir dans tes affectations actives." : "Configure une évaluation pour commencer la saisie."} /></div>
      ) : (
        <>
          <div className={styles.toolbar}>
            <label className={styles.field}>
              Évaluation
              <select
                className={styles.select}
                value={selectedId}
                onChange={(event) => setSelectedId(event.target.value)}
              >
                {components.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.code} — {entry.label} (
                    {ASSESSMENT_TYPE_LABELS[entry.assessmentType] ??
                      entry.assessmentType}
                    , /{entry.maxScore}) · {entry.ueLabel}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {component && rows.length === 0 ? (
            <div className={styles.panel}><EmptyState title="Aucun étudiant" description="Aucun inscrit validé sur l'UE de cette évaluation." /></div>
          ) : component ? (
            <>
              <div className={styles.panel}><div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Étudiant</th>
                      <th>État</th>
                      <th>Note /{component.maxScore}</th>
                      <th>Statut enregistré</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => {
                      const draft =
                        drafts[`${component.id}:${row.enrollmentId}`] ??
                        draftFromExisting(row.existing);
                      const needsCorrectionReason =
                        row.existing?.status === "validated" ||
                        row.existing?.status === "published";
                      return (
                        <tr
                          key={row.enrollmentId}
                          className="u-cascade-row"
                          style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}
                        >
                          <td>{row.studentName}</td>
                          <td>
                            <select
                              className={styles.select}
                              aria-label={`État de ${row.studentName}`}
                              value={draft.gradeState}
                              disabled={busy !== null}
                              onChange={(event) =>
                                updateDraft(row, {
                                  gradeState: event.target.value as GradeState,
                                  ...(event.target.value !== "present"
                                    ? { scoreText: "" }
                                    : {}),
                                })
                              }
                            >
                              {GRADE_STATES.map((state) => (
                                <option key={state} value={state}>
                                  {GRADE_STATE_LABELS[state]}
                                </option>
                              ))}
                            </select>
                            {needsCorrectionReason ? (
                              <label className={styles.field}>
                                Motif de correction (obligatoire)
                                <span className={styles.hint}>
                                  Après publication : Scolarité/Direction
                                  uniquement, validation par une autre
                                  personne, ancienne note conservée.
                                </span>
                                <input
                                  className={styles.input}
                                  maxLength={500}
                                  value={draft.correctionReason}
                                  disabled={busy !== null}
                                  onChange={(event) =>
                                    updateDraft(row, {
                                      correctionReason: event.target.value,
                                    })
                                  }
                                  placeholder="Motif tracé dans l'historique"
                                />
                              </label>
                            ) : null}
                          </td>
                          <td>
                            <input
                              className={styles.input}
                              aria-label={`Note de ${row.studentName}`}
                              inputMode="decimal"
                              value={draft.scoreText}
                              disabled={busy !== null || draft.gradeState !== "present"}
                              onChange={(event) =>
                                updateDraft(row, { scoreText: event.target.value })
                              }
                              placeholder={
                                draft.gradeState === "present"
                                  ? `0 à ${component.maxScore}`
                                  : "Sans note"
                              }
                            />
                          </td>
                          <td>
                            {row.existing
                              ? (GRADE_STATUS_LABELS[row.existing.status] ??
                                row.existing.status)
                              : "Non saisie"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div></div>
              <div className={styles.actions}>
                <span className={styles.hint}>
                  {changedRows.length} modification{changedRows.length > 1 ? "s" : ""}
                </span>
                <ActionMenu
                  label="Plus d'actions"
                  items={[{ label: busy === "draft" ? "Enregistrement…" : "Enregistrer en brouillon", disabled: busy !== null || changedRows.length === 0, onSelect: () => void save("draft") }]}
                />
                <button
                  type="button"
                  className={styles.button}
                  disabled={busy !== null || changedRows.length === 0}
                  onClick={() => void save("submitted")}
                >
                  {busy === "submitted"
                    ? "Soumission…"
                    : "Soumettre à validation"}
                </button>
              </div>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
