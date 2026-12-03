"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import styles from "@/components/dashboard/Management.module.css";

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
    <section className={styles.manager} aria-label="Structure académique">
      <header>
        <h2 className={styles.panelTitle}>Structure pédagogique</h2>
        <p className={styles.hint}>Créez les classes, ajoutez les enseignants puis organisez les cours de l&apos;établissement.</p>
      </header>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {notice ? <p className={styles.success} role="status">{notice}</p> : null}
      <div className={styles.formGrid}>
        <article className={styles.panel}>
          <h3 className={styles.panelTitle}>Créer une classe</h3>
          <form onSubmit={createClass} className={styles.manager}>
            <label className={styles.field}>Nom de la classe *
              <input required minLength={1} maxLength={120} className={styles.input} value={className} onChange={(event) => setClassName(event.target.value)} placeholder="L1 Informatique" />
            </label>
            <label className={styles.field}>Niveau
              <select className={styles.select} value={classLevel} onChange={(event) => setClassLevel(event.target.value)}>
                <option value="">Non précisé</option>
                {["maternelle","primaire","college","lycee","universite"].map((level) => <option key={level} value={level}>{level[0].toUpperCase() + level.slice(1)}</option>)}
              </select>
            </label>
            <label className={styles.field}>Option / série (facultatif)
              <input maxLength={120} className={styles.input} value={classOption} onChange={(event) => setClassOption(event.target.value)} placeholder="Sciences mathématiques" />
            </label>
            <button type="submit" disabled={busy !== null} className={styles.button}>{busy === "class" ? "Création…" : "Créer la classe"}</button>
          </form>
          <p className={styles.hint}>{classes.length} classe(s) active(s).</p>
        </article>
        {canCreateTeachers ? (
          <article className={styles.panel}>
            <h3 className={styles.panelTitle}>Ajouter un enseignant</h3>
            <form onSubmit={createTeacher} className={styles.manager}>
              <label className={styles.field}>Nom *
                <input required minLength={1} maxLength={100} className={styles.input} value={teacherName} onChange={(event) => setTeacherName(event.target.value)} />
              </label>
              <label className={styles.field}>Prénom
                <input maxLength={100} className={styles.input} value={teacherFirstName} onChange={(event) => setTeacherFirstName(event.target.value)} />
              </label>
              <label className={styles.field}>E-mail
                <input type="email" className={styles.input} value={teacherEmail} onChange={(event) => setTeacherEmail(event.target.value)} />
              </label>
              <label className={styles.field}>Téléphone
                <input maxLength={32} className={styles.input} value={teacherPhone} onChange={(event) => setTeacherPhone(event.target.value)} />
              </label>
              <label className={styles.field}>Tarif pour 2 h (GNF)
                <input type="number" min={0} max={2000000000} step={1} required className={styles.input} value={ratePer2Hours} onChange={(event) => setRatePer2Hours(event.target.value)} />
              </label>
              <label className={styles.field}>Équivalent pour 1 h (GNF)
                <output className={styles.input} style={{ display: "block" }}>
                  {((Number(ratePer2Hours) || 0) / 2).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} GNF
                </output>
              </label>
              <button type="submit" disabled={busy !== null} className={styles.button}>{busy === "teacher" ? "Création…" : "Créer l'enseignant"}</button>
            </form>
            <p className={styles.hint}>{teachers.length} enseignant(s) actif(s).</p>
          </article>
        ) : (
          <article className={styles.panel}>
            <h3 className={styles.panelTitle}>Enseignants</h3>
            <p className={styles.hint}>La création des fiches enseignant est réservée à la direction et aux administrateurs.</p>
            <strong className={styles.name}>{teachers.length}</strong>
            <p className={styles.hint}>Enseignant(s) actif(s).</p>
          </article>
        )}
      </div>
      <article className={styles.panel}>
        <div className={styles.pagination}>
          <div>
            <h3 className={styles.panelTitle}>Créer un cours</h3>
            <p className={styles.hint}>Les conflits de classe, d&apos;enseignant et de salle sont vérifiés par le serveur.</p>
          </div>
        </div>
        <form onSubmit={createCourse} className={styles.formGrid} style={{ marginTop: 14 }}>
          <label className={styles.field}>Intitulé du cours *
            <input required minLength={1} maxLength={120} className={styles.input} value={courseName} onChange={(event) => setCourseName(event.target.value)} placeholder="Algorithmique" />
          </label>
          <label className={styles.field}>Classe *
            <select required className={styles.select} value={courseClass} onChange={(event) => setCourseClass(event.target.value)}>
              <option value="">Choisir une classe</option>
              {classes.map((item) => <option key={item.id} value={item.id}>{item.nom}</option>)}
            </select>
          </label>
          <label className={styles.field}>Enseignant (facultatif)
            <select className={styles.select} value={courseTeacher} onChange={(event) => setCourseTeacher(event.target.value)}>
              <option value="">Non affecté</option>
              {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{[teacher.prenom, teacher.nom].filter(Boolean).join(" ")}</option>)}
            </select>
          </label>
          <label className={styles.field}>Jour
            <select className={styles.select} value={courseDay} onChange={(event) => setCourseDay(event.target.value)}>
              {DAYS.map((day, index) => <option key={day} value={index}>{day}</option>)}
            </select>
          </label>
          <label className={styles.field}>Début
            <input required type="time" className={styles.input} value={startTime} onChange={(event) => setStartTime(event.target.value)} />
          </label>
          <label className={styles.field}>Fin
            <input required type="time" className={styles.input} value={endTime} onChange={(event) => setEndTime(event.target.value)} />
          </label>
          <label className={styles.field}>Salle (facultatif)
            <input maxLength={64} className={styles.input} value={room} onChange={(event) => setRoom(event.target.value)} />
          </label>
          <div className={styles.actions}>
            <button type="submit" disabled={busy !== null || !classes.length} className={styles.button}>{busy === "course" ? "Création…" : "Créer le cours"}</button>
          </div>
        </form>
        <div className={styles.tableWrap} style={{ marginTop: 18 }}>
          <table className={styles.table}>
            <thead><tr>{["Cours","Classe","Enseignant","Jour","Horaire","Salle"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
            <tbody>
              {courses.map((course) => (
                <tr key={course.id}>
                  <td><strong className={styles.name}>{course.nom}</strong></td>
                  <td>{classes.find((item) => item.id === course.classe_id)?.nom ?? "—"}</td>
                  <td>{teachers.find((item) => item.id === course.teacher_id)?.nom ?? "—"}</td>
                  <td>{DAYS[course.jour_semaine] ?? "—"}</td>
                  <td><span className={styles.muted}>{course.heure_debut}–{course.heure_fin}</span></td>
                  <td>{course.salle ?? "—"}</td>
                </tr>
              ))}
              {!courses.length ? <tr><td colSpan={6} className={styles.empty}>Aucun cours créé.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <p className={styles.hint} style={{ marginTop: 12 }}>Les cours qui chevauchent un autre cours de la même classe, du même enseignant ou de la même salle sont refusés.</p>
      </article>
    </section>
  );
}
