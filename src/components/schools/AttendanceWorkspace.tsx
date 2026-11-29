"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";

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

const controlStyle: CSSProperties = {
  width: "100%",
  minHeight: 42,
  padding: "9px 11px",
  border: "1px solid #d5dee8",
  borderRadius: 8,
  color: "#172b45",
  background: "#fff",
  font: "inherit",
};
const labelStyle: CSSProperties = {
  display: "grid",
  gap: 6,
  color: "#526780",
  fontSize: 13,
  fontWeight: 600,
};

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
    <section style={{ marginTop: 28, padding: 22, border: "1px solid #dce4ed", borderRadius: 14, background: "#fff" }}>
      <h2 style={{ margin: "0 0 6px", fontSize: 19 }}>Saisie des présences</h2>
      <p style={{ margin: "0 0 18px", color: "#718197", fontSize: 13 }}>Les enseignants ne peuvent pointer que les élèves de la classe associée à leurs cours.</p>
      <form onSubmit={submit} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12, alignItems: "end" }}>
        <label style={labelStyle}>Cours
          <select required value={courseId} onChange={(event) => setCourseId(event.target.value)} style={controlStyle}>
            <option value="">Choisir un cours</option>
            {courses.map((course) => <option key={course.id} value={course.id}>{course.nom} · {course.jour_semaine}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Élève
          <select required value={effectiveStudentId} onChange={(event) => setStudentId(event.target.value)} style={controlStyle}>
            <option value="">Choisir un élève</option>
            {eligibleStudents.map((student) => <option key={student.id} value={student.id}>{student.prenom ? `${student.prenom} ${student.nom}` : student.nom} · {student.code_qr}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Date
          <input required type="date" value={date} onChange={(event) => setDate(event.target.value)} style={controlStyle} />
        </label>
        <label style={labelStyle}>Heure
          <input required type="time" value={time} onChange={(event) => setTime(event.target.value)} style={controlStyle} />
        </label>
        <label style={labelStyle}>Statut
          <select value={status} onChange={(event) => setStatus(event.target.value as Attendance["statut"])} style={controlStyle}>
            <option value="present">Présent</option>
            <option value="absent">Absent</option>
            <option value="retard">En retard</option>
          </select>
        </label>
        <label style={labelStyle}>Motif / note
          <input required minLength={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} style={controlStyle} />
        </label>
        <button type="submit" disabled={busy || !courseId || !studentId || !eligibleStudents.length} style={{ minHeight: 42, padding: "0 15px", border: 0, borderRadius: 8, background: "#173f70", color: "#fff", fontWeight: 650, cursor: "pointer" }}>
          {busy ? "Enregistrement…" : "Enregistrer la présence"}
        </button>
      </form>
      {selectedCourse && eligibleStudents.length === 0 ? <p style={{ color: "#8a4d35", fontSize: 13 }}>Aucun élève visible dans la classe de ce cours.</p> : null}
      {error ? <p role="alert" style={{ color: "#9c3f32", fontSize: 13 }}>{error}</p> : null}
      {notice ? <p role="status" style={{ color: "#24634b", fontSize: 13 }}>{notice}</p> : null}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginTop: 24, marginBottom: 8 }}>
        <strong style={{ fontSize: 14 }}>Pointages du {date}</strong>
        <button type="button" onClick={() => void load()} style={{ border: "1px solid #dce4ed", background: "#fff", borderRadius: 8, padding: "8px 12px", color: "#173f70", cursor: "pointer" }}>Actualiser</button>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr>{["Élève","Heure","Statut","Motif"].map((label) => <th key={label} style={{ textAlign: "left", padding: 10, borderBottom: "1px solid #dce4ed", color: "#526780" }}>{label}</th>)}</tr></thead>
          <tbody>
            {history.map((entry) => <tr key={entry.id}>
              <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{nameById.get(entry.student_id) ?? "Élève non chargé"}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{new Date(entry.scanned_at).toLocaleTimeString("fr-FR", { timeZone: "Africa/Conakry", hour: "2-digit", minute: "2-digit" })}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{entry.statut === "present" ? "Présent" : entry.statut === "absent" ? "Absent" : "En retard"}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{entry.motif ?? "—"}</td>
            </tr>)}
            {!history.length ? <tr><td colSpan={4} style={{ padding: 14, color: "#718197" }}>Aucun pointage pour cette sélection.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
