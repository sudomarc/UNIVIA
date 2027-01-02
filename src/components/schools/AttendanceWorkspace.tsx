"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { CountUp, Toast } from "@/components/ui/motion";

const PAGE_SIZE = 25;

type Student = { id: string; nom: string; prenom: string | null; classe_id: string; code_qr: string };
type Course = { id: string; nom: string; classe_id: string; jour_semaine: number; heure_debut: string; heure_fin: string };
type Attendance = { id: string; student_id: string; course_id: string; scanned_at: string; statut: "present" | "absent" | "retard"; motif: string | null };

function currentConakryTime(): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Conakry",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date());
}

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error ?? "erreur");
  return body as T;
}

function errorLabel(code: string): string {
  const labels: Record<string, string> = {
    champs_invalides: "Vérifiez la date, l'heure, le cours, l'élève et le motif.",
    contexte_academique_invalide: "Cet élève ne correspond pas à la classe ou au jour de ce cours.",
    cours_non_attribue: "Vous ne pouvez enregistrer une présence que pour vos propres cours.",
    presence_deja_enregistree: "Une présence existe déjà pour cet élève et ce cours.",
    profil_enseignant_non_associe: "Ce compte n'est pas associé à une fiche enseignant.",
    permission_presence_requise: "Vous n'avez pas l'autorisation de saisir les présences.",
    trop_de_requetes: "Trop de saisies. Réessaie dans une minute.",
  };
  return labels[code] ?? "Impossible d'enregistrer la présence.";
}

export default function AttendanceWorkspace({
  slug,
  students,
  courses,
  today,
}: {
  slug: string;
  students: Student[];
  courses: Course[];
  today: string;
}) {
  const base = `/api/schools/${encodeURIComponent(slug)}/attendance`;
  const [courseId, setCourseId] = useState(courses[0]?.id ?? "");
  const [studentId, setStudentId] = useState("");
  const [roster, setRoster] = useState<Student[]>(students);
  const [date, setDate] = useState(today);
  const [time, setTime] = useState(currentConakryTime);
  const [status, setStatus] = useState<Attendance["statut"]>("present");
  const [reason, setReason] = useState("Saisie manuelle");
  const [history, setHistory] = useState<Attendance[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const selectedCourse = courses.find((course) => course.id === courseId) ?? null;
  const eligibleStudents = useMemo(
    () => roster.filter((student) => selectedCourse && student.classe_id === selectedCourse.classe_id),
    [roster, selectedCourse]
  );
  const effectiveStudentId = eligibleStudents.some((student) => student.id === studentId)
    ? studentId
    : "";
  const nameById = useMemo(
    () => new Map(roster.map((student) => [student.id, [student.prenom, student.nom].filter(Boolean).join(" ")])),
    [roster]
  );

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!selectedCourse) {
        setRoster([]);
        return;
      }
      void (async () => {
        try {
          const query = new URLSearchParams({ classe: selectedCourse.classe_id, page: "1", perPage: "100" });
          const result = await readJson<{ students: Student[] }>(
            await fetch(`/api/schools/${encodeURIComponent(slug)}/students?${query.toString()}`, {
              credentials: "same-origin",
              cache: "no-store",
            })
          );
          if (!cancelled) setRoster(result.students);
        } catch {
          if (!cancelled) setRoster([]);
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selectedCourse, slug]);

  const load = useCallback(async () => {
    if (!date) return;
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ date, page: String(page), perPage: String(PAGE_SIZE) });
      if (courseId) query.set("cours", courseId);
      const result = await readJson<{ attendances: Attendance[]; total: number }>(
        await fetch(`${base}?${query.toString()}`, { credentials: "same-origin", cache: "no-store" })
      );
      setHistory(result.attendances);
      setTotal(result.total ?? result.attendances.length);
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "erreur"));
    } finally {
      setLoading(false);
    }
  }, [base, courseId, date, page]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await readJson(await fetch(base, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          student_id: effectiveStudentId,
          course_id: courseId,
          date,
          heure: time,
          statut: status,
          motif: reason,
        }),
      }));
      setShowForm(false);
      setNotice("Présence enregistrée.");
      // Même retour tactile que le scanner QR, si l'appareil le permet.
      navigator.vibrate?.(40);
      setReason("Saisie manuelle");
      await load();
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "erreur"));
    } finally {
      setBusy(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <section className={styles.manager} aria-label="Suivi des présences">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Présences</h2>
          <p className={styles.lead}>
            <CountUp value={total} /> pointage{total > 1 ? "s" : ""}
            {history.length > 0
              ? ` · ${history.filter((entry) => entry.statut === "present").length} présent${history.filter((entry) => entry.statut === "present").length > 1 ? "s" : ""} sur cette page`
              : ""}
          </p>
        </div>
        <div className={styles.headerActions}>
          <button type="button" className={styles.button} onClick={() => setShowForm(true)}>+ Pointer</button>
        </div>
      </div>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}{" "}
          <button type="button" className={styles.inlineLink} onClick={() => void load()}>
            Réessayer
          </button>
        </p>
      ) : null}
      {notice ? (
        <Toast className={`${styles.success} ${styles.noticeRow}`}>
          <span className={styles.successRing} aria-hidden="true">✓</span>
          {notice}
        </Toast>
      ) : null}
      <Modal isOpen={showForm} onClose={() => setShowForm(false)} title="Pointer une présence" size="md">
        <form onSubmit={submit} className={styles.manager}><div className={styles.formGrid}>
          <label className={styles.field}>Cours
            <select required value={courseId} onChange={(event) => { setCourseId(event.target.value); setPage(1); }} className={styles.select}>
              <option value="">Choisir un cours</option>
              {courses.map((course) => <option key={course.id} value={course.id}>{course.nom} · {course.jour_semaine}</option>)}
            </select>
          </label>
          <label className={styles.field}>Élève
            <select required value={effectiveStudentId} onChange={(event) => setStudentId(event.target.value)} className={styles.select}>
              <option value="">Choisir un élève</option>
              {eligibleStudents.map((student) => <option key={student.id} value={student.id}>{[student.prenom, student.nom].filter(Boolean).join(" ")} · {student.code_qr}</option>)}
            </select>
          </label>
          <label className={styles.field}>Date
            <input required type="date" value={date} onChange={(event) => { setDate(event.target.value); setPage(1); }} className={styles.input} />
          </label>
          <label className={styles.field}>Heure
            <input required type="time" value={time} onChange={(event) => setTime(event.target.value)} className={styles.input} />
          </label>
          <label className={styles.field}>Statut
            <select value={status} onChange={(event) => setStatus(event.target.value as Attendance["statut"])} className={styles.select}>
              <option value="present">Présent</option>
              <option value="absent">Absent</option>
              <option value="retard">En retard</option>
            </select>
          </label>
          <label className={styles.field}>Motif / note
            <input required minLength={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} className={styles.input} />
          </label>
          </div>
          {selectedCourse && eligibleStudents.length === 0 ? <p className={styles.error}>Aucun élève visible dans la classe de ce cours.</p> : null}
          <div className={styles.actions}>
            <button type="button" className={styles.buttonSecondary} onClick={() => setShowForm(false)}>Annuler</button>
            <button type="submit" disabled={busy || !courseId || !effectiveStudentId || !eligibleStudents.length} className={styles.button}>
              {busy ? "Enregistrement…" : "Enregistrer"}
            </button>
          </div>
        </form>
      </Modal>

      <div className={styles.toolbar}>
        <label className={styles.field}>Date
          <input type="date" value={date} onChange={(event) => { setDate(event.target.value); setPage(1); }} className={styles.input} />
        </label>
        <label className={styles.field}>Cours
          <select value={courseId} onChange={(event) => { setCourseId(event.target.value); setPage(1); }} className={styles.select}>
            <option value="">Tous les cours</option>
            {courses.map((course) => <option key={course.id} value={course.id}>{course.nom} · {course.jour_semaine}</option>)}
          </select>
        </label>
      </div>
      <article className={styles.panel}>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Étudiant</th><th>Heure</th><th>Statut</th><th>Motif</th></tr></thead>
            <tbody>
              {history.map((entry, index) => (
                <tr
                  key={entry.id}
                  className="u-cascade-row"
                  style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}
                >
                  <td><strong className={styles.name}>{nameById.get(entry.student_id) ?? "Étudiant non chargé"}</strong></td>
                  <td>{new Date(entry.scanned_at).toLocaleTimeString("fr-FR", { timeZone: "Africa/Conakry", hour: "2-digit", minute: "2-digit" })}</td>
                  <td>
                    <span className={
                      entry.statut === "present" ? styles.statusSuccess
                        : entry.statut === "absent" ? styles.statusDanger
                          : styles.statusWarning
                    }>
                      {entry.statut === "present" ? "Présent" : entry.statut === "absent" ? "Absent" : "En retard"}
                    </span>
                  </td>
                  <td>{entry.motif ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {loading && !history.length ? (
          <div className={styles.skeletonList} role="status" aria-label="Chargement des pointages">
            {[0, 1, 2].map((row) => (
              <div key={row} className={styles.skeletonRow} aria-hidden="true">
                <span className={styles.skeletonAvatar} />
                <span className={styles.skeletonLine} />
                <span className={styles.skeletonLineShort} />
              </div>
            ))}
          </div>
        ) : !history.length ? (
          <EmptyState title="Aucun pointage" description="Pointez la première présence du jour." action={<button type="button" className={styles.button} onClick={() => setShowForm(true)}>+ Pointer</button>} />
        ) : null}
      </article>
      <div className={styles.pagination}>
        <span className={styles.hint}>Page {page} sur {totalPages}</span>
        <div className={styles.actions}>
          <button type="button" className={styles.buttonSecondary} disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Précédent</button>
          <button type="button" className={styles.buttonSecondary} disabled={page >= totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))}>Suivant</button>
        </div>
      </div>
    </section>
  );
}
