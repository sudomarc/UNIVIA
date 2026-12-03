"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import styles from "@/components/dashboard/Management.module.css";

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
    champs_invalides: "Vérifie la date, l'heure, le cours, l'élève et le motif.",
    contexte_academique_invalide: "Cet élève ne correspond pas à la classe ou au jour de ce cours.",
    cours_non_attribue: "Tu ne peux enregistrer une présence que pour tes propres cours.",
    presence_deja_enregistree: "Une présence existe déjà pour cet élève et ce cours.",
    profil_enseignant_non_associe: "Ce compte n'est pas associé à une fiche enseignant.",
    permission_presence_requise: "Tu n'as pas l'autorisation de saisir les présences.",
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
  const [busy, setBusy] = useState(false);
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
    setError("");
    try {
      const query = new URLSearchParams({ date });
      if (courseId) query.set("cours", courseId);
      const result = await readJson<{ attendances: Attendance[] }>(
        await fetch(`${base}?${query.toString()}`, { credentials: "same-origin", cache: "no-store" })
      );
      setHistory(result.attendances);
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "erreur"));
    }
  }, [base, courseId, date]);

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
      setNotice("Présence enregistrée.");
      setReason("Saisie manuelle");
      await load();
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "erreur"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.manager} aria-label="Suivi des présences">
      <article className={styles.panel}>
        <div className={styles.pagination}>
          <div>
            <h2 className={styles.panelTitle}>Saisie des présences</h2>
            <p className={styles.hint}>Les enseignants ne peuvent pointer que les élèves des cours qui leur sont attribués.</p>
          </div>
          <span className={styles.muted}>{history.length} pointage(s)</span>
        </div>
        <form onSubmit={submit} className={styles.formGrid} style={{ marginTop: 16 }}>
          <label className={styles.field}>Cours
            <select required value={courseId} onChange={(event) => setCourseId(event.target.value)} className={styles.select}>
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
            <input required type="date" value={date} onChange={(event) => setDate(event.target.value)} className={styles.input} />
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
          <div className={styles.actions}>
            <button type="submit" disabled={busy || !courseId || !effectiveStudentId || !eligibleStudents.length} className={styles.button}>
              {busy ? "Enregistrement…" : "Enregistrer la présence"}
            </button>
          </div>
        </form>
        {selectedCourse && eligibleStudents.length === 0 ? <p className={styles.error}>Aucun élève visible dans la classe de ce cours.</p> : null}
        {error ? <p role="alert" className={styles.error}>{error}</p> : null}
        {notice ? <p role="status" className={styles.success}>{notice}</p> : null}
      </article>

      <article className={styles.panel}>
        <div className={styles.pagination}>
          <div>
            <h2 className={styles.panelTitle}>Registre des pointages</h2>
            <p className={styles.hint}>Historique pour la date et le cours sélectionnés.</p>
          </div>
          <button type="button" className={styles.buttonSecondary} onClick={() => void load()}>Actualiser</button>
        </div>
        <div className={styles.tableWrap} style={{ marginTop: 14 }}>
          <table className={styles.table}>
            <thead><tr><th>Étudiant</th><th>Heure</th><th>Statut</th><th>Motif</th></tr></thead>
            <tbody>
              {history.map((entry) => (
                <tr key={entry.id}>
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
              {!history.length ? <tr><td colSpan={4} className={styles.empty}>Aucun pointage pour cette sélection.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}
