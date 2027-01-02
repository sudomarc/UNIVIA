"use client";

import { useCallback, useEffect, useState, type FormEvent, type CSSProperties } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { CountUp } from "@/components/ui/motion";

type SchoolClass = { id: string; nom: string; niveau: string | null; option: string | null };
type Teacher = { id: string; nom: string; prenom: string | null; email?: string | null; hourly_rate_gnf?: number };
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
    champs_invalides: "Vérifiez les champs saisis.",
    email_enseignant_duplique: "Cette adresse e-mail est déjà associée à un enseignant.",
    creation_enseignant_impossible: "L'enseignant n'a pas pu être créé.",
    enseignant_invalide: "L'enseignant sélectionné n'appartient pas à cet établissement.",
    creation_cours_impossible: "Le cours n'a pas pu être créé.",
    conflit_horaire: "Ce créneau entre en conflit avec un autre cours : ",
    conflit_horaire_concurrent: "Un autre cours a été enregistré au même moment. Actualise la liste.",
    verification_conflits_indisponible: "Impossible de vérifier les conflits horaires.",
    permission_scolarite_requise: "Vous n'avez pas les droits nécessaires pour cette opération.",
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
  const [hourlyRate, setHourlyRate] = useState("0");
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
  const [form, setForm] = useState<"class" | "teacher" | "course" | null>(null);
  const [visibleCourses, setVisibleCourses] = useState(25);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError("");
    setLoading(true);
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
    } finally {
      setLoading(false);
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
      setForm(null);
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
          hourly_rate_gnf: Number(hourlyRate),
        }),
      }));
      setTeachers((items) => [...items, result.teacher].sort((a, b) => a.nom.localeCompare(b.nom, "fr")));
      setTeacherName("");
      setTeacherFirstName("");
      setTeacherEmail("");
      setTeacherPhone("");
      setHourlyRate("0");
      setForm(null);
      setNotice("Enseignant créé. Invitez son compte depuis Équipe.");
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
      setForm(null);
      setNotice("Cours créé.");
      await load();
    } catch (cause) {
      setError(friendlyError(cause instanceof Error ? cause.message : "creation_cours_impossible"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className={styles.manager} aria-label="Structure académique">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}><h2 className={styles.title}>Structure</h2></div>
        <div className={styles.headerActions}>
          <ActionMenu
            label="Plus d'actions"
            items={[
              { label: "Nouvelle classe…", onSelect: () => setForm("class") },
              ...(canCreateTeachers ? [{ label: "Nouvel enseignant…", onSelect: () => setForm("teacher") }] : []),
            ]}
          />
          <button type="button" className={styles.button} disabled={!classes.length} onClick={() => setForm("course")}>+ Nouveau cours</button>
        </div>
      </div>
      <div className={styles.metrics}>
        <article className={styles.metric}><span className={styles.metricLabel}>Classes</span><strong className={styles.metricValue}><CountUp value={classes.length} /></strong></article>
        <article className={styles.metric}><span className={styles.metricLabel}>Enseignants</span><strong className={styles.metricValue}><CountUp value={teachers.length} /></strong></article>
        <article className={styles.metric}><span className={styles.metricLabel}>Cours</span><strong className={styles.metricValue}><CountUp value={courses.length} /></strong></article>
      </div>
      {error ? (
        <div className={styles.noticeRow}>
          <p className={styles.error} role="alert">{error}</p>
          <button type="button" className={styles.buttonSecondary} onClick={() => void load()}>Réessayer</button>
        </div>
      ) : null}
      {loading && !classes.length && !courses.length ? (
        <div className={styles.panel}><div className={styles.skeletonList} role="status" aria-label="Chargement des classes et cours">
          {[0, 1, 2].map((row) => (<div key={row} className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>))}
        </div></div>
      ) : null}
      {notice ? <p className={styles.success} role="status">{notice}</p> : null}
      <Modal isOpen={form === "class"} onClose={() => setForm(null)} title="Nouvelle classe" size="sm">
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
            <div className={styles.actions}>
              <button type="button" className={styles.buttonSecondary} onClick={() => setForm(null)}>Annuler</button>
              <button type="submit" disabled={busy !== null} className={styles.button}>{busy === "class" ? "Création…" : "Créer"}</button>
            </div>
          </form>
      </Modal>
        {canCreateTeachers ? (
          <Modal isOpen={form === "teacher"} onClose={() => setForm(null)} title="Nouvel enseignant" size="md">
            <form onSubmit={createTeacher} className={styles.manager}><div className={styles.formGrid}>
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
              <label className={styles.field}>Tarif horaire (GNF)
                <input type="number" min={0} max={1000000000} step={1} required className={styles.input} value={hourlyRate} onChange={(event) => setHourlyRate(event.target.value)} />
              </label>
              </div>
              <div className={styles.actions}>
                <button type="button" className={styles.buttonSecondary} onClick={() => setForm(null)}>Annuler</button>
                <button type="submit" disabled={busy !== null} className={styles.button}>{busy === "teacher" ? "Création…" : "Créer"}</button>
              </div>
            </form>
          </Modal>
        ) : null}
      <Modal isOpen={form === "course"} onClose={() => setForm(null)} title="Nouveau cours" size="md">
        <form onSubmit={createCourse} className={styles.manager}><div className={styles.formGrid}>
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
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.buttonSecondary} onClick={() => setForm(null)}>Annuler</button>
            <button type="submit" disabled={busy !== null || !classes.length} className={styles.button}>{busy === "course" ? "Création…" : "Créer"}</button>
          </div>
        </form>
      </Modal>
      <article className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h3 className={styles.panelTitle}>Classes</h3>
            <p className={styles.panelHint}>{classes.length} classe{classes.length > 1 ? "s" : ""} dans l&apos;établissement.</p>
          </div>
          <div className={styles.headerActions}>
            <button type="button" className={styles.buttonSecondary} onClick={() => setForm("class")}>+ Nouvelle classe</button>
          </div>
        </div>
        {!loading && !classes.length ? (
          <EmptyState title="Aucune classe" description="Crée la première classe pour y rattacher élèves et cours." action={<button type="button" className={styles.button} onClick={() => setForm("class")}>+ Nouvelle classe</button>} />
        ) : (
          <ul className={`${styles.panelList} u-cascade`}>
            {classes.map((item, index) => (
              <li key={item.id} className={styles.listRow} style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                <div className={styles.listMain}>
                  <span className={styles.listTitle}>{item.nom}</span>
                  <span className={styles.listMeta}>{[item.niveau, item.option].filter(Boolean).join(" · ") || "Niveau non précisé"}</span>
                </div>
                <span className={styles.pill}>{courses.filter((course) => course.classe_id === item.id).length} cours</span>
              </li>
            ))}
          </ul>
        )}
      </article>
      <article className={styles.panel}>
        <div className={styles.panelHeader}><h3 className={styles.panelTitle}>Cours</h3></div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr>{["Cours","Classe","Enseignant","Jour","Horaire","Salle"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
            <tbody>
              {courses.slice(0, visibleCourses).map((course, index) => (
                <tr key={course.id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                  <td><strong className={styles.name}>{course.nom}</strong></td>
                  <td>{classes.find((item) => item.id === course.classe_id)?.nom ?? "—"}</td>
                  <td>{teachers.find((item) => item.id === course.teacher_id)?.nom ?? "—"}</td>
                  <td>{DAYS[course.jour_semaine] ?? "—"}</td>
                  <td><span className={styles.muted}>{course.heure_debut}–{course.heure_fin}</span></td>
                  <td>{course.salle ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!courses.length ? (
          <EmptyState title="Aucun cours" description={classes.length ? "Créez le premier cours." : "Créez d'abord une classe."} action={<button type="button" className={styles.button} onClick={() => setForm(classes.length ? "course" : "class")}>{classes.length ? "+ Nouveau cours" : "+ Nouvelle classe"}</button>} />
        ) : null}
      </article>
      {courses.length > visibleCourses ? (
        <div className={styles.pagination}>
          <span className={styles.hint}>{visibleCourses} sur {courses.length}</span>
          <button type="button" className={styles.buttonSecondary} onClick={() => setVisibleCourses((value) => value + 25)}>Afficher plus</button>
        </div>
      ) : null}
    </section>
  );
}
