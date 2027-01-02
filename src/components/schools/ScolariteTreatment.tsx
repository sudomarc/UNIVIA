"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";
import {
  SCOLARITE_TASK_LABELS,
  scolariteTaskActions,
  scolariteTreatmentErrorLabel,
  type ScolariteTaskAction,
  type ScolariteTaskItem,
  type ScolariteTaskKind,
} from "@/lib/scolarite-workspace";

/**
 * Écrans de traitement Scolarité (#201) : inscriptions, notes soumises,
 * résultats à délibérer/publier. Chaque action passe par l'API tenant
 * existante (#171/#185/#187), qui revérifie rôle, statut, historique et
 * atomicité côté serveur. Saisie, validation et publication restent
 * séparées : le registrar valide, seule la Direction publie.
 */

const KIND_ORDER: readonly ScolariteTaskKind[] = ["enrollment", "grade", "result"];

function requestFor(
  slug: string,
  item: ScolariteTaskItem,
  action: ScolariteTaskAction,
  deliberationReference: string
): { url: string; init: RequestInit } {
  const base = `/api/schools/${encodeURIComponent(slug)}`;
  const headers = { "Content-Type": "application/json" };
  if (item.kind === "enrollment") {
    return {
      url: `${base}/administrative-enrollments`,
      init: {
        method: "PATCH",
        headers,
        body: JSON.stringify({ id: item.id, to_status: action.apiValue }),
      },
    };
  }
  if (item.kind === "grade") {
    return {
      url: `${base}/student-grades`,
      init: {
        method: "PATCH",
        headers,
        body: JSON.stringify({ id: item.id, action: action.apiValue }),
      },
    };
  }
  return {
    url: `${base}/student-results`,
    init: {
      method: "POST",
      headers,
      body: JSON.stringify({
        action: action.apiValue,
        result_id: item.id,
        ...(action.apiValue === "validate" && deliberationReference.trim()
          ? { deliberation_reference: deliberationReference.trim() }
          : {}),
      }),
    },
  };
}

export default function ScolariteTreatment({
  slug,
  role,
  items: initialItems,
  unavailableKinds,
}: {
  slug: string;
  role: string;
  items: ScolariteTaskItem[];
  /** Files dont la table n'est pas encore déployée sur cet environnement. */
  unavailableKinds: ScolariteTaskKind[];
}) {
  const router = useRouter();
  const [items, setItems] = useState<ScolariteTaskItem[]>(initialItems);
  const [activeKind, setActiveKind] = useState<ScolariteTaskKind>("enrollment");
  const [references, setReferences] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(25);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [permissionDenied, setPermissionDenied] = useState(false);

  const byKind = useMemo(() => {
    const grouped: Record<ScolariteTaskKind, ScolariteTaskItem[]> = {
      enrollment: [],
      grade: [],
      result: [],
    };
    for (const item of items) grouped[item.kind].push(item);
    return grouped;
  }, [items]);
  const visible = byKind[activeKind];
  const unavailable = unavailableKinds.includes(activeKind);

  async function act(item: ScolariteTaskItem, action: ScolariteTaskAction) {
    setBusyId(item.id);
    setError("");
    setNotice("");
    const snapshot = items;
    const applyLocally = () => setItems((current) =>
      current.flatMap((entry) => {
        if (entry.id !== item.id) return [entry];
        if (entry.kind === "enrollment" && action.apiValue === "pending") return [{ ...entry, status: "pending" }];
        if (entry.kind === "enrollment" && action.apiValue === "draft") return [{ ...entry, status: "draft" }];
        if (entry.kind === "result" && action.apiValue === "validate") return [{ ...entry, status: "validated" }];
        return [];
      })
    );
    applyLocally();
    try {
      const { url, init } = requestFor(slug, item, action, references[item.id] ?? "");
      const response = await fetch(url, {
        ...init,
        credentials: "same-origin",
        cache: "no-store",
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        const code = body.error ?? "erreur";
        if (response.status === 403) setPermissionDenied(true);
        if (
          code === "inscription_deja_modifiee" ||
          code === "note_deja_traitee" ||
          code === "resultat_deja_traite"
        ) {
          setItems((current) => current.filter((entry) => entry.id !== item.id));
          router.refresh();
        }
        if (!["inscription_deja_modifiee", "note_deja_traitee", "resultat_deja_traite"].includes(code)) {
          setItems(snapshot);
        }
        setError(scolariteTreatmentErrorLabel(code));
        return;
      }
      setNotice(`${action.label} : fait pour ${item.studentName}.`);
      router.refresh();
    } catch {
      setItems(snapshot);
      setError("Réseau indisponible. L'action n'a pas été envoyée, réessaie.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className={styles.manager} aria-label="Traitement Scolarité">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>À traiter</h2>
          <p className={styles.lead}>{items.length} tâche{items.length > 1 ? "s" : ""} en attente</p>
        </div>
      </div>
      <div className={styles.tabList} role="tablist" aria-label="Files Scolarité">
        {KIND_ORDER.map((kind) => (
          <button
            key={kind}
            type="button"
            role="tab"
            aria-selected={activeKind === kind}
            className={activeKind === kind ? styles.tabActive : styles.tab}
            onClick={() => { setActiveKind(kind); setVisibleCount(25); }}
          >
            {SCOLARITE_TASK_LABELS[kind].title}
            <span className={styles.tabCount}>{byKind[kind].length}</span>
          </button>
        ))}
      </div>

      {permissionDenied ? (
        <p role="alert" className={styles.error}>
          Accès refusé pour ton rôle sur cette action.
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

      {unavailable ? (
        <div className={styles.panel}><EmptyState title="Fonctionnalité non déployée" description="Cette file n'est pas encore activée." /></div>
      ) : visible.length === 0 ? (
        <div className={styles.panel}><EmptyState title={SCOLARITE_TASK_LABELS[activeKind].empty} /></div>
      ) : (
        <div className={styles.panel}><div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Étudiant</th>
                <th>Détail</th>
                <th>Statut</th>
                <th>Ancienneté / échéance</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {visible.slice(0, visibleCount).map((item, index) => {
                const actions = scolariteTaskActions(item, role);
                return (
                  <tr key={item.id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                    <td>{item.studentName}</td>
                    <td>{item.detail}</td>
                    <td>{item.status}</td>
                    <td>{item.timing?.label ?? "—"}</td>
                    <td>
                      {actions.length === 0 ? (
                        <span className={styles.hint}>
                          Aucune action pour ton rôle à cette étape.
                        </span>
                      ) : (
                        <div className={styles.actions}>
                          {item.kind === "result" && item.status === "calculated" ? (
                            <label className={styles.field}>
                              Référence du procès-verbal (facultatif)
                              <input
                                className={styles.input}
                                maxLength={120}
                                value={references[item.id] ?? ""}
                                onChange={(event) =>
                                  setReferences((current) => ({
                                    ...current,
                                    [item.id]: event.target.value,
                                  }))
                                }
                                placeholder="PV de délibération"
                              />
                            </label>
                          ) : null}
                          {actions.slice(0, 1).map((action) => (
                            <button
                              key={action.key}
                              type="button"
                              className={action.key === "return" ? styles.buttonSecondary : styles.button}
                              disabled={busyId !== null}
                              onClick={() => void act(item, action)}
                            >
                              {busyId === item.id ? "Traitement…" : action.label}
                            </button>
                          ))}
                          {actions.length > 1 ? (
                            <ActionMenu
                              label={"Plus d'actions pour " + item.studentName}
                              items={actions.slice(1).map((action) => ({
                                label: action.label,
                                disabled: busyId !== null,
                                onSelect: () => void act(item, action),
                              }))}
                            />
                          ) : null}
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
      {visible.length > visibleCount ? (
        <div className={styles.pagination}>
          <span className={styles.hint}>{visibleCount} sur {visible.length}</span>
          <button type="button" className={styles.buttonSecondary} onClick={() => setVisibleCount((value) => value + 25)}>Afficher plus</button>
        </div>
      ) : null}
    </section>
  );
}
