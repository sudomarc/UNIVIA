"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import Link from "next/link";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import {
  LESSON_LOG_STATUS_LABELS,
  resolveTeacherWorkspaceState,
  splitTeacherAssignments,
  teacherWorkspaceErrorLabel,
  validateLessonLog,
  type TeacherAssignmentDisplay,
} from "@/lib/teacher-workspace";

/**
 * Écrans Enseignant (#433) : affectations actuelles/historiques et
 * cahier de texte, strictement limités au périmètre de l'enseignant.
 * Chaque écriture passe par l'API tenant `lesson-logs`, qui revérifie
 * auteur, affectation active couvrant la date de séance et tenant.
 * Hors ligne : aucune file locale simulée, la saisie est bloquée et
 * dite non conservée.
 */

type LessonLog = {
  id: string;
  teaching_assignment_id: string;
  session_date: string;
  title: string;
  content: string;
  syllabus_progress_percent: number;
  resources: { title: string; url: string }[];
  status: string;
};

export default function TeacherWorkspace({
  slug,
  assignments,
  assignmentsUnavailable,
  today,
}: {
  slug: string;
  assignments: TeacherAssignmentDisplay[];
  assignmentsUnavailable: boolean;
  today: string;
}) {
  const online = useSyncExternalStore(
    (onChange) => {
      window.addEventListener("online", onChange);
      window.addEventListener("offline", onChange);
      return () => {
        window.removeEventListener("online", onChange);
        window.removeEventListener("offline", onChange);
      };
    },
    () => navigator.onLine,
    () => true
  );
  const { current, historical } = useMemo(
    () => splitTeacherAssignments(assignments, today),
    [assignments, today]
  );

  const [logs, setLogs] = useState<LessonLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [logsError, setLogsError] = useState("");
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [notDeployed, setNotDeployed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showLogForm, setShowLogForm] = useState(false);
  const [visibleLogs, setVisibleLogs] = useState(25);
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    assignmentId: "",
    sessionDate: today,
    title: "",
    content: "",
    progress: "0",
    resourceTitle: "",
    resourceUrl: "",
    status: "draft" as "draft" | "published",
  });

  const loadLogs = useCallback(async () => {
    setLoadingLogs(true);
    setLogsError("");
    try {
      const response = await fetch(
        `/api/schools/${encodeURIComponent(slug)}/lesson-logs`,
        { credentials: "same-origin", cache: "no-store" }
      );
      const body = (await response.json().catch(() => ({}))) as {
        lesson_logs?: LessonLog[];
        error?: string;
      };
      if (!response.ok) {
        const code = body.error ?? "erreur";
        if (response.status === 403) setPermissionDenied(true);
        if (response.status === 503) setNotDeployed(true);
        setLogsError(teacherWorkspaceErrorLabel(code));
        setLogs([]);
        return;
      }
      setLogs(body.lesson_logs ?? []);
    } catch {
      setLogsError("Réseau indisponible : cahier de texte non chargé.");
      setLogs([]);
    } finally {
      setLoadingLogs(false);
    }
  }, [slug]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Load the teacher's lesson logs from the tenant API on mount.
    void loadLogs();
  }, [loadLogs]);

  const logsState = resolveTeacherWorkspaceState({
    loading: loadingLogs,
    permissionDenied,
    online,
    // Aucune file locale pour le cahier de texte : jamais de faux
    // « en attente de synchronisation ».
    pendingSyncCount: 0,
    error: logsError !== "" && !notDeployed,
    itemCount: logs.length,
  });

  async function createLog() {
    if (!online) {
      setLogsError(
        "Hors ligne : la saisie n'est pas conservée sur cet appareil. Reconnecte-toi pour enregistrer."
      );
      return;
    }
    const resources =
      form.resourceTitle.trim() || form.resourceUrl.trim()
        ? [{ title: form.resourceTitle.trim(), url: form.resourceUrl.trim() }]
        : [];
    const validated = validateLessonLog({
      session_date: form.sessionDate,
      title: form.title,
      content: form.content,
      syllabus_progress_percent: Number(form.progress),
      resources,
      status: form.status,
    });
    if (!validated.ok) {
      setLogsError(teacherWorkspaceErrorLabel(validated.error));
      return;
    }
    if (!form.assignmentId) {
      setLogsError(teacherWorkspaceErrorLabel("affectation_invalide"));
      return;
    }
    setBusy(true);
    setLogsError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/schools/${encodeURIComponent(slug)}/lesson-logs`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          cache: "no-store",
          body: JSON.stringify({
            teaching_assignment_id: form.assignmentId,
            ...validated.value,
          }),
        }
      );
      const body = (await response.json().catch(() => ({}))) as {
        lesson_log?: LessonLog;
        error?: string;
      };
      if (!response.ok) {
        const code = body.error ?? "erreur";
        if (response.status === 403) setPermissionDenied(true);
        if (response.status === 503) setNotDeployed(true);
        setLogsError(teacherWorkspaceErrorLabel(code));
        return;
      }
      if (body.lesson_log) {
        setLogs((currentLogs) => [body.lesson_log as LessonLog, ...currentLogs]);
      }
      setForm((currentForm) => ({
        ...currentForm,
        title: "",
        content: "",
        resourceTitle: "",
        resourceUrl: "",
      }));
      setShowLogForm(false);
      setNotice("Séance enregistrée.");
    } catch {
      setLogsError("Réseau indisponible : l'entrée n'a pas été envoyée.");
    } finally {
      setBusy(false);
    }
  }

  const assignmentLabel = (id: string) =>
    assignments.find((assignment) => assignment.id === id)?.label ??
    "Affectation";

  return (
    <section className={styles.manager}>
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Mes cours</h2>
          <p className={styles.lead}>{current.length} affectation{current.length > 1 ? "s" : ""} en cours</p>
        </div>
        <div className={styles.headerActions}>
          <Link className={styles.button} href={`/${slug}/grades`}>Saisir les notes</Link>
        </div>
      </div>
      <article className={styles.panel} aria-label="Mes affectations">
        {assignmentsUnavailable ? (
          <EmptyState title="Bientôt disponible" description="Les affectations datées ne sont pas encore activées." />
        ) : assignments.length === 0 ? (
          <EmptyState title="Aucune affectation" description="Aucun cours rattaché à ta fiche enseignant." />
        ) : (
          <>
            <h3 className={styles.groupTitle}>En cours</h3>
            {current.length === 0 ? (
              <EmptyState title="Rien en cours" description="Aucune affectation active aujourd'hui." />
            ) : (
              <div>
                {current.map((assignment, index) => (
                  <div key={assignment.id} className={`${styles.listRow} u-cascade-row`} style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                    <span className={styles.rowMain}>
                      <span className={styles.rowTitle}>{assignment.label}</span>
                      <span className={styles.rowMeta}>
                        {[assignment.groupLabel, assignment.startsOn || assignment.endsOn ? `${assignment.startsOn ?? "…"} → ${assignment.endsOn ?? "…"}` : null].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
            {historical.length > 0 ? (
              <>
                <h3 className={styles.groupTitle}>Passées</h3>
                <div>
                  {historical.map((assignment, index) => (
                    <div key={assignment.id} className={`${styles.listRow} u-cascade-row`} style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                      <span className={styles.rowMain}>
                        <span className={styles.rowTitle}>{assignment.label}</span>
                        <span className={styles.rowMeta}>
                          {[assignment.groupLabel, assignment.closedAt ? "Clôturée" : assignment.isActive ? "Hors période" : "Inactive"].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : null}
          </>
        )}
      </article>

      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}><h2 className={styles.title}>Cahier de texte</h2></div>
        <div className={styles.headerActions}>
          <button type="button" className={styles.button} disabled={current.length === 0} onClick={() => setShowLogForm(true)}>+ Nouvelle séance</button>
        </div>
      </div>
      <article className={styles.panel} aria-label="Cahier de texte">

        {!online ? (
          <p role="status" className={styles.error}>
            Hors ligne : le cahier de texte ne conserve aucune saisie locale.
            Reconnecte-toi pour enregistrer une séance.
          </p>
        ) : null}
        {permissionDenied ? (
          <p role="alert" className={styles.error}>
            Accès refusé : cette action est hors de ton périmètre enseignant.
          </p>
        ) : null}
        {logsError ? (
          <p role="alert" className={styles.error}>
            {logsError}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className={styles.success}>
            {notice}
          </p>
        ) : null}

        {notDeployed ? (
          <p className={styles.hint} role="status">
            {teacherWorkspaceErrorLabel("fonctionnalite_non_deployee")}
          </p>
        ) : (
          <>
            <Modal isOpen={showLogForm} onClose={() => setShowLogForm(false)} title="Nouvelle séance" size="md">
            <div className={styles.manager}><div className={styles.formGrid}>
              <label className={styles.field}>
                Affectation
                <select
                  className={styles.select}
                  value={form.assignmentId}
                  disabled={busy || current.length === 0}
                  onChange={(event) =>
                    setForm((f) => ({ ...f, assignmentId: event.target.value }))
                  }
                >
                  <option value="">Choisir une affectation actuelle…</option>
                  {current.map((assignment) => (
                    <option key={assignment.id} value={assignment.id}>
                      {assignment.label}
                      {assignment.groupLabel ? ` · ${assignment.groupLabel}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                Date de séance
                <input
                  className={styles.input}
                  type="date"
                  value={form.sessionDate}
                  disabled={busy}
                  onChange={(event) =>
                    setForm((f) => ({ ...f, sessionDate: event.target.value }))
                  }
                />
              </label>
              <label className={styles.field}>
                Titre de la séance
                <input
                  className={styles.input}
                  maxLength={200}
                  value={form.title}
                  disabled={busy}
                  onChange={(event) =>
                    setForm((f) => ({ ...f, title: event.target.value }))
                  }
                />
              </label>
              <label className={styles.field}>
                Progression du syllabus (%)
                <input
                  className={styles.input}
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={form.progress}
                  disabled={busy}
                  onChange={(event) =>
                    setForm((f) => ({ ...f, progress: event.target.value }))
                  }
                />
              </label>
              <label className={styles.field}>
                Contenu réalisé
                <textarea
                  className={styles.textarea}
                  maxLength={10000}
                  value={form.content}
                  disabled={busy}
                  onChange={(event) =>
                    setForm((f) => ({ ...f, content: event.target.value }))
                  }
                />
              </label>
              <label className={styles.field}>
                Ressource partagée (titre, facultatif)
                <input
                  className={styles.input}
                  maxLength={200}
                  value={form.resourceTitle}
                  disabled={busy}
                  onChange={(event) =>
                    setForm((f) => ({ ...f, resourceTitle: event.target.value }))
                  }
                />
              </label>
              <label className={styles.field}>
                Lien HTTPS de la ressource
                <input
                  className={styles.input}
                  type="url"
                  placeholder="https://…"
                  value={form.resourceUrl}
                  disabled={busy}
                  onChange={(event) =>
                    setForm((f) => ({ ...f, resourceUrl: event.target.value }))
                  }
                />
              </label>
              <label className={styles.field}>
                Statut
                <select
                  className={styles.select}
                  value={form.status}
                  disabled={busy}
                  onChange={(event) =>
                    setForm((f) => ({
                      ...f,
                      status: event.target.value as "draft" | "published",
                    }))
                  }
                >
                  <option value="draft">Brouillon</option>
                  <option value="published">Publié</option>
                </select>
              </label>
            </div>
            </div>
            <div className={styles.actions}>
              <button type="button" className={styles.buttonSecondary} onClick={() => setShowLogForm(false)}>Annuler</button>
              <button
                type="button"
                className={styles.button}
                disabled={busy || !online || current.length === 0}
                onClick={() => void createLog()}
              >
                {busy ? "Enregistrement…" : "Enregistrer"}
              </button>
            </div>
            </Modal>

            {logsState === "loading" && logs.length === 0 ? (
              <div className={styles.skeletonList} aria-hidden="true">
                {[0, 1, 2].map((row) => (
                  <div key={row} className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
                ))}
              </div>
            ) : logs.length === 0 ? (
              <EmptyState title="Aucune séance" description="Enregistre ta première séance." action={<button type="button" className={styles.button} disabled={current.length === 0} onClick={() => setShowLogForm(true)}>+ Nouvelle séance</button>} />
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Séance</th>
                      <th>Progression</th>
                      <th>Statut</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.slice(0, visibleLogs).map((log, index) => (
                      <tr key={log.id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                        <td>{log.session_date}</td>
                        <td>
                          <strong>{log.title}</strong>
                          <div className={styles.hint}>
                            {assignmentLabel(log.teaching_assignment_id)}
                          </div>
                          <div>{log.content}</div>
                          {log.resources?.map((resource) => (
                            <div key={resource.url}>
                              <a href={resource.url} target="_blank" rel="noreferrer">
                                {resource.title}
                              </a>
                            </div>
                          ))}
                        </td>
                        <td>{log.syllabus_progress_percent} %</td>
                        <td>
                          {LESSON_LOG_STATUS_LABELS[log.status] ?? log.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {logs.length > visibleLogs ? (
              <div className={styles.pagination} style={{ padding: "12px 20px" }}>
                <span className={styles.hint}>{visibleLogs} sur {logs.length}</span>
                <button type="button" className={styles.buttonSecondary} onClick={() => setVisibleLogs((value) => value + 25)}>Afficher plus</button>
              </div>
            ) : null}
          </>
        )}
      </article>
    </section>
  );
}
