"use client";

import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from "react";

type SchoolClass = { id: string; nom: string; niveau: string | null; option: string | null };
type Teacher = { id: string; nom: string; prenom: string | null; email?: string | null; rate_per_2_hours_gnf?: number };
type Course = {
  id: string;
  nom: string;
  classe_id: string;
  teacher_id: string | null;
  jour_semaine: number;
  heure_debut: string;
  heure_fin: string;
  salle: string | null;
};

const DAYS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];

async function requestJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string; detail?: string }).detail
    ?? (body as { error?: string }).error ?? "erreur");
  return body as T;
}

function friendlyError(code: string): string {
  const labels: Record<string, string> = {
    classe_deja_existante: "Une classe porte déjà ce nom dans cet établissement.",
    classe_invalide: "La classe sélectionnée n'appartient pas à cet établissement.",
    creation_classe_impossible: "La classe n'a pas pu être créée.",
    champs_invalides: "Vérifie les champs saisis.",
    email_enseignant_duplique: "Cette adresse e-mail est déjà associée à un enseignant.",
    creation_enseignant_impossible: "L'enseignant n'a pas pu être créé.",
    enseignant_invalide: "L'enseignant sélectionné n'appartient pas à cet établissement.",
    creation_cours_impossible: "Le cours n'a pas pu être créé.",
    conflit_horaire: "Ce créneau entre en conflit avec un autre cours : ",
    conflit_horaire_concurrent: "Un autre cours a été enregistré au même moment. Actualise la liste.",
    verification_conflits_indisponible: "Impossible de vérifier les conflits horaires.",
    permission_scolarite_requise: "Tu n'as pas les droits nécessaires pour cette opération.",
    trop_de_requetes: "Trop de demandes. Réessaie dans une minute.",
  };
  return labels[code] ?? code;
}

const labelStyle: CSSProperties = { display: "grid", gap: 6, color: "#526780", fontSize: 13, fontWeight: 600 };
const inputStyle: CSSProperties = { width: "100%", minHeight: 42, padding: "9px 11px", border: "1px solid #d5dee8", borderRadius: 8, background: "#fff", color: "#172b45", font: "inherit" };
const buttonStyle: CSSProperties = { minHeight: 40, padding: "0 14px", border: 0, borderRadius: 8, background: "#173f70", color: "#fff", fontWeight: 650, cursor: "pointer" };

export default function AcademicStructureManager({
  slug,
  role,
}: {
  slug: string;
  role: "dev" | "director" | "admin" | "registrar";
}) {
  const base = `/api/schools/${encodeURIComponent(slug)}`;
  const canCreateTeachers = role === "dev" || role === "director" || role === "admin";
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [className, setClassName] = useState("");
  const [classLevel, setClassLevel] = useState("");
  const [classOption, setClassOption] = useState("");
  const [teacherName, setTeacherName] = useState("");
  const [teacherFirstName, setTeacherFirstName] = useState("");
  const [teacherEmail, setTeacherEmail] = useState("");
  const [teacherPhone, setTeacherPhone] = useState("");
  const [ratePer2Hours, setRatePer2Hours] = useState("0");
  const [courseName, setCourseName] = useState("");
  const [courseClass, setCourseClass] = useState("");
  const [courseTeacher, setCourseTeacher] = useState("");
  const [courseDay, setCourseDay] = useState("1");
  const [startTime, setStartTime] = useState("08:00");
  const [endTime, setEndTime] = useState("09:00");
  const [room, setRoom] = useState("");
  const [busy, setBusy] = useState<"class" | "teacher" | "course" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [classResult, teacherResult, courseResult] = await Promise.all([
        requestJson<{ classes: SchoolClass[] }>(await fetch(`${base}/classes`, { credentials: "same-origin", cache: "no-store" })),
        requestJson<{ teachers: Teacher[] }>(await fetch(`${base}/teachers`, { credentials: "same-origin", cache: "no-store" })),
        requestJson<{ courses: Course[] }>(await fetch(`${base}/courses`, { credentials: "same-origin", cache: "no-store" })),
      ]);
      setClasses(classResult.classes);
      setTeachers(teacherResult.teachers);
      setCourses(courseResult.courses);
      if (!courseClass && classResult.classes[0]) setCourseClass(classResult.classes[0].id);
    } catch (cause) {
      setError(friendlyError(cause instanceof Error ? cause.message : "erreur"));
    }
  }, [base, courseClass]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function createClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("class");
    setError("");
    setNotice("");
    try {
      const result = await requestJson<{ classroom: SchoolClass }>(await fetch(`${base}/classes`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nom: className, niveau: classLevel || null, option: classOption || null }),
      }));
      setClasses((items) => [...items, result.classroom].sort((a, b) => a.nom.localeCompare(b.nom, "fr")));
      setCourseClass(result.classroom.id);
      setClassName("");
      setClassOption("");
      setNotice("Classe créée.");
    } catch (cause) {
      setError(friendlyError(cause instanceof Error ? cause.message : "creation_classe_impossible"));
    } finally {
      setBusy(null);
    }
  }

  async function createTeacher(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("teacher");
    setError("");
    setNotice("");
    try {
      const result = await requestJson<{ teacher: Teacher }>(await fetch(`${base}/teachers`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom: teacherName,
          prenom: teacherFirstName || null,
          email: teacherEmail || null,
          telephone: teacherPhone || null,
          rate_per_2_hours_gnf: Number(ratePer2Hours),
        }),
      }));
      setTeachers((items) => [...items, result.teacher].sort((a, b) => a.nom.localeCompare(b.nom, "fr")));
      setTeacherName("");
      setTeacherFirstName("");
      setTeacherEmail("");
      setTeacherPhone("");
      setRatePer2Hours("0");
      setNotice("Enseignant créé. Tu peux maintenant inviter son compte depuis « Gérer l'équipe ».");
    } catch (cause) {
      setError(friendlyError(cause instanceof Error ? cause.message : "creation_enseignant_impossible"));
    } finally {
      setBusy(null);
    }
  }

  async function createCourse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("course");
    setError("");
    setNotice("");
    try {
      await requestJson(await fetch(`${base}/courses`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom: courseName,
          classe_id: courseClass,
          teacher_id: courseTeacher || null,
          jour_semaine: Number(courseDay),
          heure_debut: startTime,
          heure_fin: endTime,
          salle: room || null,
        }),
      }));
      setCourseName("");
      setRoom("");
      setNotice("Cours créé et ajouté à l'emploi du temps.");
      await load();
    } catch (cause) {
      setError(friendlyError(cause instanceof Error ? cause.message : "creation_cours_impossible"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section style={{ marginTop: 28, display: "grid", gap: 16 }}>
      <header>
        <h2 style={{ margin: 0, fontSize: 20 }}>Structure pédagogique</h2>
        <p style={{ margin: "6px 0 0", color: "#718197", fontSize: 13 }}>Crée les classes, ajoute les enseignants puis organise les cours de l&apos;établissement.</p>
      </header>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,320px),1fr))", gap: 16 }}>
        <article style={{ padding: 20, border: "1px solid #dce4ed", borderRadius: 14, background: "#fff" }}>
          <h3 style={{ margin: "0 0 14px", fontSize: 17 }}>Créer une classe</h3>
          <form onSubmit={createClass} style={{ display: "grid", gap: 10 }}>
            <label style={labelStyle}>Nom de la classe *
              <input required minLength={1} maxLength={120} style={inputStyle} value={className} onChange={(event) => setClassName(event.target.value)} placeholder="7e A" />
            </label>
            <label style={labelStyle}>Niveau
              <select style={inputStyle} value={classLevel} onChange={(event) => setClassLevel(event.target.value)}>
                <option value="">Non précisé</option>
                {["maternelle","primaire","college","lycee","universite"].map((level) => <option key={level} value={level}>{level[0].toUpperCase() + level.slice(1)}</option>)}
              </select>
            </label>
            <label style={labelStyle}>Option / série (facultatif)
              <input maxLength={120} style={inputStyle} value={classOption} onChange={(event) => setClassOption(event.target.value)} placeholder="Sciences Mathématiques" />
            </label>
            <button type="submit" disabled={busy !== null} style={buttonStyle}>{busy === "class" ? "Création…" : "Créer la classe"}</button>
          </form>
          <p style={{ margin: "12px 0 0", color: "#718197", fontSize: 12 }}>{classes.length} classe(s) active(s).</p>
        </article>

        {canCreateTeachers ? <article style={{ padding: 20, border: "1px solid #dce4ed", borderRadius: 14, background: "#fff" }}>
          <h3 style={{ margin: "0 0 14px", fontSize: 17 }}>Ajouter un enseignant</h3>
          <form onSubmit={createTeacher} style={{ display: "grid", gap: 10 }}>
            <label style={labelStyle}>Nom *
              <input required minLength={1} maxLength={100} style={inputStyle} value={teacherName} onChange={(event) => setTeacherName(event.target.value)} />
            </label>
            <label style={labelStyle}>Prénom
              <input maxLength={100} style={inputStyle} value={teacherFirstName} onChange={(event) => setTeacherFirstName(event.target.value)} />
            </label>
            <label style={labelStyle}>E-mail
              <input type="email" style={inputStyle} value={teacherEmail} onChange={(event) => setTeacherEmail(event.target.value)} />
            </label>
            <label style={labelStyle}>Téléphone
              <input maxLength={32} style={inputStyle} value={teacherPhone} onChange={(event) => setTeacherPhone(event.target.value)} />
            </label>
            <label style={labelStyle}>Tarif pour 2 h (GNF)
              <input type="number" min={0} max={2000000000} step={1} required style={inputStyle} value={ratePer2Hours} onChange={(event) => setRatePer2Hours(event.target.value)} />
            </label>
            <label style={labelStyle}>Équivalent pour 1 h (GNF)
              <output style={{ ...inputStyle, display: "block" }}>
                {((Number(ratePer2Hours) || 0) / 2).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} GNF
              </output>
            </label>
            <button type="submit" disabled={busy !== null} style={buttonStyle}>{busy === "teacher" ? "Création…" : "Créer l'enseignant"}</button>
          </form>
          <p style={{ margin: "12px 0 0", color: "#718197", fontSize: 12 }}>{teachers.length} enseignant(s) actif(s).</p>
        </article> : <article style={{ padding: 20, border: "1px solid #dce4ed", borderRadius: 14, background: "#fff" }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 17 }}>Enseignants</h3>
          <p style={{ color: "#718197", fontSize: 13 }}>La création des fiches enseignant est réservée à la direction et aux administrateurs.</p>
          <strong style={{ fontSize: 24 }}>{teachers.length}</strong>
          <p style={{ margin: "3px 0 0", color: "#718197", fontSize: 12 }}>Enseignant(s) actif(s).</p>
        </article>}
      </div>

      <article style={{ padding: 20, border: "1px solid #dce4ed", borderRadius: 14, background: "#fff" }}>
        <h3 style={{ margin: "0 0 14px", fontSize: 17 }}>Créer un cours</h3>
        <form onSubmit={createCourse} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12, alignItems: "end" }}>
          <label style={labelStyle}>Intitulé du cours *
            <input required minLength={1} maxLength={120} style={inputStyle} value={courseName} onChange={(event) => setCourseName(event.target.value)} placeholder="Mathématiques" />
          </label>
          <label style={labelStyle}>Classe *
            <select required style={inputStyle} value={courseClass} onChange={(event) => setCourseClass(event.target.value)}>
              <option value="">Choisir une classe</option>
              {classes.map((item) => <option key={item.id} value={item.id}>{item.nom}</option>)}
            </select>
          </label>
          <label style={labelStyle}>Enseignant (facultatif)
            <select style={inputStyle} value={courseTeacher} onChange={(event) => setCourseTeacher(event.target.value)}>
              <option value="">Non affecté</option>
              {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.prenom ? `${teacher.prenom} ${teacher.nom}` : teacher.nom}</option>)}
            </select>
          </label>
          <label style={labelStyle}>Jour
            <select style={inputStyle} value={courseDay} onChange={(event) => setCourseDay(event.target.value)}>
              {DAYS.map((day, index) => <option key={day} value={index}>{day}</option>)}
            </select>
          </label>
          <label style={labelStyle}>Début
            <input required type="time" style={inputStyle} value={startTime} onChange={(event) => setStartTime(event.target.value)} />
          </label>
          <label style={labelStyle}>Fin
            <input required type="time" style={inputStyle} value={endTime} onChange={(event) => setEndTime(event.target.value)} />
          </label>
          <label style={labelStyle}>Salle (facultatif)
            <input maxLength={64} style={inputStyle} value={room} onChange={(event) => setRoom(event.target.value)} />
          </label>
          <button type="submit" disabled={busy !== null || !classes.length} style={buttonStyle}>{busy === "course" ? "Création…" : "Créer le cours"}</button>
        </form>
        {error ? <p role="alert" style={{ margin: "12px 0 0", color: "#9c3f32", fontSize: 13 }}>{error}</p> : null}
        {notice ? <p role="status" style={{ margin: "12px 0 0", color: "#24634b", fontSize: 13 }}>{notice}</p> : null}
        <div style={{ overflowX: "auto", marginTop: 20 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead><tr>{["Cours","Classe","Enseignant","Jour","Horaire","Salle"].map((heading) => <th key={heading} style={{ padding: 10, textAlign: "left", color: "#526780", borderBottom: "1px solid #dce4ed" }}>{heading}</th>)}</tr></thead>
            <tbody>
              {courses.map((course) => <tr key={course.id}>
                <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{course.nom}</td>
                <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{classes.find((item) => item.id === course.classe_id)?.nom ?? "—"}</td>
                <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{teachers.find((item) => item.id === course.teacher_id)?.nom ?? "—"}</td>
                <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{DAYS[course.jour_semaine] ?? "—"}</td>
                <td style={{ padding: 10, borderBottom: "1px solid #edf1f5", whiteSpace: "nowrap" }}>{course.heure_debut}–{course.heure_fin}</td>
                <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{course.salle ?? "—"}</td>
              </tr>)}
              {!courses.length ? <tr><td colSpan={6} style={{ padding: 14, color: "#718197" }}>Aucun cours créé.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <p style={{ color: "#718197", fontSize: 12 }}>Les cours qui chevauchent un autre cours de la même classe, enseignant ou salle sont refusés.</p>
      </article>
    </section>
  );
}
