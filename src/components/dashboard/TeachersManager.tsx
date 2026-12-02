"use client";

import { useCallback, useEffect, useState } from "react";
import { formatGnf } from "@/lib/scolarite";
import styles from "./Management.module.css";

type ClassOption = { id: string; nom: string; is_demo?: boolean };
type Props = { demoMode: boolean; classes: ClassOption[]; onChanged?: () => void };
type Course = {
  id: string;
  nom: string;
  classe_id: string;
  salle: string | null;
  jour_semaine: number;
  heure_debut: string;
  heure_fin: string;
  classes?: { nom: string } | null;
};
type Teacher = {
  id: string;
  nom: string;
  prenom: string | null;
  email: string | null;
  telephone: string | null;
  rate_per_2_hours_gnf: number;
  archived_at: string | null;
  courses: Course[];
};
type Activity = {
  id: string;
  activity_date: string;
  subject: string;
  course_id: string | null;
  classe_id: string | null;
  hours: number | string;
  planned_hours: number | string | null;
  attendance_status: "present" | "absent" | "cancelled";
  note: string | null;
  validated: boolean;
  validated_at: string | null;
  classes?: { nom: string } | null;
  courses?: { nom: string } | null;
};
type PayrollRow = {
  teacher_id: string;
  teacher_name: string;
  total_hours: number | string;
  rate_per_2_hours_gnf: number | string;
  salary_gnf: number | string;
  finalized_at?: string;
};
type ApiBody = { error?: string };
type ClassAttendance = {
  classe_id: string;
  class_name: string;
  honored_sessions: number;
  planned_sessions: number;
  cancelled_sessions: number;
  attendance_rate_percent: number | null;
};

function isAttendanceStatus(value: string): value is "present" | "absent" | "cancelled" {
  return value === "present" || value === "absent" || value === "cancelled";
}

const DAYS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const TODAY = new Intl.DateTimeFormat("fr-CA", {
  timeZone: "Africa/Conakry",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const CURRENT_MONTH = TODAY.slice(0, 7);

function formatHourlyGnf(ratePer2Hours: number | string): string {
  return `${(Number(ratePer2Hours) / 2).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} GNF`;
}

async function responseJson<T>(response: Response): Promise<T> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = body && typeof body === "object" && "error" in body
      ? String((body as ApiBody).error ?? `http_${response.status}`)
      : `http_${response.status}`;
    throw new Error(error);
  }
  if (!body || typeof body !== "object") throw new Error("reponse_invalide");
  return body as T;
}

function teacherName(teacher: Pick<Teacher, "prenom" | "nom">): string {
  return [teacher.prenom, teacher.nom].filter(Boolean).join(" ");
}

function scheduledCourseHours(course: Course): number {
  const toMinutes = (time: string) => {
    const [hours, minutes] = time.split(":").map(Number);
    return hours * 60 + minutes;
  };
  return Math.round((toMinutes(course.heure_fin) - toMinutes(course.heure_debut)) / 60 * 100) / 100;
}

function errorText(error: unknown): string {
  const labels: Record<string, string> = {
    enseignants_indisponibles: "Impossible de charger les enseignants.",
    emploi_du_temps_indisponible: "Impossible de charger les emplois du temps.",
    historique_activites_indisponible: "Impossible de charger l’historique des activités.",
    paie_indisponible: "Impossible de charger le calcul des salaires.",
    cours_indisponible: "Impossible de charger le cours sélectionné.",
    cours_introuvable: "Ce cours n’est pas affecté à cet enseignant ou n’est plus actif.",
    date_hors_emploi_du_temps: "La date choisie ne correspond pas au jour prévu dans l’emploi du temps.",
    seance_pas_terminee: "La présence ne peut être enregistrée qu’après la fin du cours.",
    heures_seance_invalides: "Les heures doivent être positives et ne pas dépasser la durée prévue du cours.",
    seance_deja_enregistree: "La présence de ce cours est déjà enregistrée pour cette date.",
    modification_activite_impossible: "Impossible de corriger cette activité.",
    email_enseignant_duplique: "Cette adresse e-mail est déjà utilisée par un enseignant actif.",
    creation_enseignant_impossible: "Impossible de créer la fiche enseignant.",
    modification_enseignant_impossible: "Impossible de modifier la fiche enseignant.",
    champs_activite_invalides: "Vérifie la date, la matière, la classe et les heures (maximum 24 h).",
    paie_deja_finalisee: "La paie de ce mois est déjà finalisée ; les activités ne sont plus modifiables.",
    activite_deja_validee: "Cette activité est déjà validée.",
    validation_activite_impossible: "Impossible de valider cette activité.",
    enregistrement_activite_impossible: "Impossible d’enregistrer l’activité.",
    mois_non_clos: "La paie ne peut être finalisée qu’après la fin du mois.",
    aucun_enseignant: "Aucun enseignant actif à inclure dans la paie.",
    finalisation_paie_impossible: "Impossible de finaliser la paie.",
    reponse_invalide: "Réponse serveur invalide.",
  };
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "erreur_inconnue";
  return labels[message] ?? message.replaceAll("_", " ");
}

export function TeachersManager({ demoMode, classes, onChanged }: Props) {
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [teacherPage, setTeacherPage] = useState(1);
  const [teacherTotal, setTeacherTotal] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [archived, setArchived] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [form, setForm] = useState({
    nom: "", prenom: "", email: "", telephone: "", rate_per_2_hours_gnf: "",
  });
  const [activities, setActivities] = useState<Activity[]>([]);
  const [activityPage, setActivityPage] = useState(1);
  const [activityTotal, setActivityTotal] = useState(0);
  const [editingActivityId, setEditingActivityId] = useState("");
  const [activityForm, setActivityForm] = useState({
    activity_date: TODAY, course_id: "", attendance_status: "present" as "present" | "absent" | "cancelled",
    subject: "", classe_id: "", hours: "", note: "",
  });
  const [payroll, setPayroll] = useState<{
    month: string;
    finalized: boolean;
    rows: PayrollRow[];
    classAttendance: ClassAttendance[];
  } | null>(null);
  const [month, setMonth] = useState(CURRENT_MONTH);
  const [payrollTeacherId, setPayrollTeacherId] = useState("");
  const [payrollClassId, setPayrollClassId] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadTeachers = useCallback(async (targetPage = teacherPage) => {
    setError("");
    setActivityPage(1);
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(targetPage), perPage: "50" });
      if (archived) params.set("archived", "1");
      if (demoMode) params.set("demo", "1");
      const result = await responseJson<{ teachers: Teacher[]; total: number }>(
        await fetch(`/api/teachers?${params}`, { credentials: "same-origin", cache: "no-store" })
      );
      setTeachers(result.teachers);
      setTeacherTotal(result.total);
      setSelectedId((current) => result.teachers.some((teacher) => teacher.id === current)
        ? current : result.teachers[0]?.id ?? "");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [archived, demoMode, teacherPage]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- Load the teacher roster from the API.
  useEffect(() => { void loadTeachers(); }, [loadTeachers]);

  const loadActivities = useCallback(async () => {
    if (!selectedId) return;
    try {
      const params = new URLSearchParams({ page: String(activityPage), perPage: "50" });
      if (demoMode) params.set("demo", "1");
      const result = await responseJson<{ activities: Activity[]; total: number }>(
        await fetch(`/api/teachers/${selectedId}/activities?${params}`, { credentials: "same-origin", cache: "no-store" })
      );
      setActivities(result.activities);
      setActivityTotal(result.total);
    } catch (err) {
      setError(errorText(err));
    }
  }, [activityPage, demoMode, selectedId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- Load activity history when the selected teacher changes.
  useEffect(() => { void loadActivities(); }, [loadActivities]);

  const loadPayroll = useCallback(async () => {
    try {
      const params = new URLSearchParams({ month });
      if (demoMode) params.set("demo", "1");
      if (payrollTeacherId) params.set("teacher_id", payrollTeacherId);
      if (payrollClassId) params.set("class_id", payrollClassId);
      const result = await responseJson<{
        month: string;
        finalized: boolean;
        rows: PayrollRow[];
        classAttendance: ClassAttendance[];
      }>(
        await fetch(`/api/teachers/payroll?${params}`, { credentials: "same-origin", cache: "no-store" })
      );
      setPayroll(result);
    } catch (err) {
      setError(errorText(err));
      setPayroll(null);
    }
  }, [demoMode, month, payrollClassId, payrollTeacherId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- Load payroll data when the selected month changes.
  useEffect(() => { void loadPayroll(); }, [loadPayroll]);

  const resetForm = () => {
    setEditingId("");
    setForm({ nom: "", prenom: "", email: "", telephone: "", rate_per_2_hours_gnf: "" });
  };

  const saveTeacher = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        ...form,
        rate_per_2_hours_gnf: Number(form.rate_per_2_hours_gnf),
        is_demo: demoMode,
      };
      const result = await responseJson<{ teacher: Teacher }>(await fetch(
        editingId ? `/api/teachers/${editingId}` : "/api/teachers",
        {
          method: editingId ? "PATCH" : "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      ));
      setSelectedId(result.teacher.id);
      setActivityForm((current) => ({ ...current, course_id: "", attendance_status: "present" }));
      setEditingActivityId("");
      setNotice(editingId ? "Fiche enseignant mise à jour." : "Enseignant inscrit.");
      resetForm();
      if (!editingId) setTeacherPage(1);
      await loadTeachers(editingId ? teacherPage : 1);
      onChanged?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const setArchivedStatus = async (teacher: Teacher) => {
    const nextArchived = !teacher.archived_at;
    if (nextArchived && !window.confirm(`Archiver ${teacherName(teacher)} ? Ses activités et ses paies validées resteront conservées.`)) return;
    setError("");
    try {
      await responseJson(await fetch(`/api/teachers/${teacher.id}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived: nextArchived }),
      }));
      const nextPage = nextArchived && teacherTotal - 1 <= (teacherPage - 1) * 50
        ? Math.max(1, teacherPage - 1) : teacherPage;
      setTeacherPage(nextPage);
      await loadTeachers(nextPage);
      setNotice(nextArchived ? "Enseignant archivé." : "Enseignant réactivé.");
    } catch (err) {
      setError(errorText(err));
    }
  };

  const addActivity = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await responseJson(await fetch(
        editingActivityId
          ? `/api/teachers/activities/${editingActivityId}`
          : `/api/teachers/${selectedId}/activities`,
        {
        method: editingActivityId ? "PATCH" : "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activity_date: activityForm.activity_date,
          course_id: activityForm.course_id || null,
          attendance_status: activityForm.course_id ? activityForm.attendance_status : "present",
          subject: activityForm.course_id ? undefined : activityForm.subject,
          classe_id: activityForm.course_id ? undefined : activityForm.classe_id,
          hours: activityForm.course_id && activityForm.attendance_status !== "present"
            ? 0 : Number(activityForm.hours),
          note: activityForm.note,
          is_demo: demoMode,
        }),
      }));
      setEditingActivityId("");
      setActivityForm((current) => ({
        ...current,
        course_id: "",
        attendance_status: "present",
        subject: "",
        classe_id: "",
        hours: "",
        note: "",
      }));
      setNotice(editingActivityId
        ? "Correction enregistrée ; la séance reste à valider."
        : "Activité enregistrée ; sa présence et ses heures seront prises en compte après validation.");
      await Promise.all([loadActivities(), loadPayroll()]);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const validateActivity = async (activity: Activity) => {
    const description = activity.attendance_status === "cancelled" ? "confirmer l’annulation"
      : activity.attendance_status === "absent" ? "confirmer l’absence"
        : `valider ${Number(activity.hours)} h`;
    if (!window.confirm(`${description} de ${activity.subject} le ${activity.activity_date} ?`)) return;
    setError("");
    try {
      await responseJson(await fetch(`/api/teachers/activities/${activity.id}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ validated: true }),
      }));
      setNotice(activity.attendance_status === "cancelled"
        ? "Annulation validée ; la séance est exclue du taux de présence."
        : activity.attendance_status === "absent"
          ? "Absence validée."
          : "Heures validées ; elles sont incluses dans le calcul mensuel.");
      await Promise.all([loadActivities(), loadPayroll()]);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const finalizePayroll = async () => {
    if (month >= CURRENT_MONTH || payroll?.finalized) return;
    if (!window.confirm(`Finaliser définitivement les salaires de ${month} à partir des activités validées ?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await responseJson<{ rows: PayrollRow[] }>(await fetch("/api/teachers/payroll", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month, is_demo: demoMode }),
      }));
      await loadPayroll();
      setNotice("Paie mensuelle finalisée et enregistrée. Les activités de ce mois sont maintenant verrouillées.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const selectedTeacher = teachers.find((teacher) => teacher.id === selectedId);
  const selectedCourse = selectedTeacher?.courses.find((course) => course.id === activityForm.course_id);
  const filteredClasses = classes.filter((item) => Boolean(item.is_demo) === demoMode);
  const payrollRows = (payroll?.rows ?? []).filter((row) =>
    !payrollTeacherId || row.teacher_id === payrollTeacherId
  );
  const needsActualHours = !selectedCourse || activityForm.attendance_status === "present";
  const currentPayrollMonth = month === CURRENT_MONTH;

  return (
    <section className={styles.manager}>
      <div className={styles.toolbar}>
        <label className={styles.field} style={{ maxWidth: 220 }}>Enseignants
          <select className={styles.select} value={archived ? "archived" : "active"} onChange={(event) => { setArchived(event.target.value === "archived"); setTeacherPage(1); }}>
            <option value="active">Enseignants actifs</option>
            <option value="archived">Enseignants archivés</option>
          </select>
        </label>
        <button className={styles.buttonSecondary} type="button" onClick={() => void loadTeachers()}>Actualiser</button>
      </div>

      <div className={styles.panel}>
        <h2 className={styles.panelTitle}>{editingId ? "Modifier la fiche enseignant" : "Inscrire un enseignant"}</h2>
        <form onSubmit={saveTeacher}>
          <div className={styles.formGrid}>
            <label className={styles.field}>Nom *
              <input className={styles.input} required maxLength={100} value={form.nom} onChange={(event) => setForm({ ...form, nom: event.target.value })} />
            </label>
            <label className={styles.field}>Prénom
              <input className={styles.input} maxLength={100} value={form.prenom} onChange={(event) => setForm({ ...form, prenom: event.target.value })} />
            </label>
            <label className={styles.field}>E-mail
              <input className={styles.input} type="email" maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
            </label>
            <label className={styles.field}>Téléphone
              <input className={styles.input} type="tel" maxLength={32} value={form.telephone} onChange={(event) => setForm({ ...form, telephone: event.target.value })} />
            </label>
            <label className={styles.field}>Tarif pour 2 h (GNF) *
              <input className={styles.input} type="number" min="0" max="2000000000" step="1" required value={form.rate_per_2_hours_gnf} onChange={(event) => setForm({ ...form, rate_per_2_hours_gnf: event.target.value })} />
            </label>
            <label className={styles.field}>Équivalent pour 1 h
              <output className={styles.input} style={{ display: "block" }}>
                {formatHourlyGnf(Number(form.rate_per_2_hours_gnf) || 0)}
              </output>
            </label>
          </div>
          <div className={styles.actions} style={{ marginTop: 12 }}>
            <button className={styles.button} type="submit" disabled={busy}>{busy ? "Enregistrement…" : editingId ? "Enregistrer" : "Inscrire l’enseignant"}</button>
            {editingId && <button className={styles.buttonSecondary} type="button" onClick={resetForm}>Annuler</button>}
          </div>
        </form>
        <p className={styles.hint}>Les coordonnées sont facultatives. Les matières, classes et créneaux se gèrent dans « Gestion des cours » en liant chaque cours à un enseignant inscrit.</p>
      </div>

      {error && <p className={styles.error} role="alert">{errorText(error)}</p>}
      {notice && <p className={styles.success} role="status">{notice}</p>}

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead><tr><th>Enseignant</th><th>Contact</th><th>Tarif / 2 h</th><th>Tarif / h</th><th>Matières / classes</th><th>Actions</th></tr></thead>
          <tbody>
            {teachers.map((teacher) => (
              <tr key={teacher.id}>
                <td className={styles.name}>
                  <button className={styles.buttonSecondary} type="button" aria-pressed={selectedId === teacher.id} onClick={() => {
                    setSelectedId(teacher.id);
                    setActivityPage(1);
                    setEditingActivityId("");
                    setActivityForm((current) => ({ ...current, course_id: "", attendance_status: "present" }));
                  }}>
                    {teacherName(teacher)}
                  </button>
                </td>
                <td>{teacher.email ?? "—"}<br /><span className={styles.muted}>{teacher.telephone ?? ""}</span></td>
                <td>{formatGnf(Number(teacher.rate_per_2_hours_gnf))}</td>
                <td>{formatHourlyGnf(teacher.rate_per_2_hours_gnf)}</td>
                <td>{teacher.courses.length
                  ? teacher.courses.map((course) => `${course.nom} · ${course.classes?.nom ?? "Classe"} `).join(" | ")
                  : <span className={styles.muted}>Aucun cours affecté</span>}</td>
                <td><div className={styles.actions}>
                  <button className={styles.buttonSecondary} type="button" onClick={() => {
                    setSelectedId(teacher.id);
                    setActivityPage(1);
                    setEditingActivityId("");
                    setActivityForm((current) => ({ ...current, course_id: "", attendance_status: "present" }));
                    setEditingId(teacher.id);
                    setForm({
                      nom: teacher.nom, prenom: teacher.prenom ?? "", email: teacher.email ?? "",
                      telephone: teacher.telephone ?? "", rate_per_2_hours_gnf: String(teacher.rate_per_2_hours_gnf),
                    });
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}>Modifier</button>
                  <button className={styles.buttonSecondary} type="button" onClick={() => void setArchivedStatus(teacher)}>{teacher.archived_at ? "Réactiver" : "Archiver"}</button>
                </div></td>
              </tr>
            ))}
            {!loading && teachers.length === 0 && <tr><td colSpan={6} className={styles.empty}>Aucun enseignant dans cette liste.</td></tr>}
          </tbody>
        </table>
      </div>
      {loading && <p className={styles.hint}>Chargement des enseignants…</p>}
      <div className={styles.pagination}>
        <span>{teacherTotal} enseignant(s) · page {teacherPage}</span>
        <div className={styles.actions}>
          <button className={styles.buttonSecondary} type="button" disabled={teacherPage <= 1 || loading} onClick={() => setTeacherPage((page) => page - 1)}>Précédent</button>
          <button className={styles.buttonSecondary} type="button" disabled={teacherPage * 50 >= teacherTotal || loading} onClick={() => setTeacherPage((page) => page + 1)}>Suivant</button>
        </div>
      </div>

      {selectedTeacher && (
        <>
          <div className={styles.panel}>
            <h2 className={styles.panelTitle}>Emploi du temps — {teacherName(selectedTeacher)}</h2>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>Jour</th><th>Matière</th><th>Classe</th><th>Horaire</th><th>Salle</th></tr></thead>
                <tbody>
                  {selectedTeacher.courses.map((course) => (
                    <tr key={course.id}>
                      <td>{DAYS[course.jour_semaine] ?? "—"}</td>
                      <td className={styles.name}>{course.nom}</td>
                      <td>{course.classes?.nom ?? "—"}</td>
                      <td>{course.heure_debut.slice(0, 5)}–{course.heure_fin.slice(0, 5)}</td>
                      <td>{course.salle ?? "—"}</td>
                    </tr>
                  ))}
                  {selectedTeacher.courses.length === 0 && <tr><td colSpan={5} className={styles.empty}>Aucun cours affecté. Liez l’enseignant à un cours dans « Gestion des cours ».</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          <div className={styles.panel}>
            <h2 className={styles.panelTitle}>{editingActivityId ? "Corriger une activité en attente" : "Enregistrer une séance ou une activité"}</h2>
            <form onSubmit={addActivity}>
              <div className={styles.formGrid}>
                <label className={styles.field}>Date *
                  <input
                    className={styles.input}
                    type="date"
                    max={selectedCourse && activityForm.attendance_status === "cancelled" ? undefined : TODAY}
                    required
                    value={activityForm.activity_date}
                    onChange={(event) => setActivityForm({ ...activityForm, activity_date: event.target.value })}
                  />
                </label>
                <label className={styles.field}>Cours planifié
                  <select className={styles.select} value={activityForm.course_id} onChange={(event) => setActivityForm({
                    ...activityForm,
                    course_id: event.target.value,
                    attendance_status: "present",
                  })}>
                    <option value="">Activité hors emploi du temps</option>
                    {selectedTeacher.courses.map((course) => (
                      <option key={course.id} value={course.id}>
                        {course.nom} · {course.classes?.nom ?? "Classe"} · {DAYS[course.jour_semaine] ?? "—"}
                      </option>
                    ))}
                  </select>
                </label>
                {selectedCourse ? (
                  <label className={styles.field}>Présence à la séance *
                    <select className={styles.select} value={activityForm.attendance_status} onChange={(event) => {
                      const status = event.target.value;
                      if (isAttendanceStatus(status)) setActivityForm({ ...activityForm, attendance_status: status });
                    }}>
                      <option value="present">Présent</option>
                      <option value="absent">Absent</option>
                      <option value="cancelled">Séance annulée</option>
                    </select>
                  </label>
                ) : (
                  <>
                    <label className={styles.field}>Matière *
                      <input className={styles.input} required maxLength={120} value={activityForm.subject} onChange={(event) => setActivityForm({ ...activityForm, subject: event.target.value })} />
                    </label>
                    <label className={styles.field}>Classe
                      <select className={styles.select} value={activityForm.classe_id} onChange={(event) => setActivityForm({ ...activityForm, classe_id: event.target.value })}>
                        <option value="">Aucune classe liée</option>
                        {filteredClasses.map((classOption) => <option key={classOption.id} value={classOption.id}>{classOption.nom}</option>)}
                      </select>
                    </label>
                  </>
                )}
                {needsActualHours ? (
                  <label className={styles.field}>{selectedCourse ? "Heures réellement effectuées *" : "Heures réellement enseignées *"}
                    <input className={styles.input} type="number" min="0.01" max={selectedCourse ? scheduledCourseHours(selectedCourse) : 24} step="0.01" required value={activityForm.hours} onChange={(event) => setActivityForm({ ...activityForm, hours: event.target.value })} />
                  </label>
                ) : (
                  <p className={styles.hint}>Aucune heure n’est retenue pour une absence ou une séance annulée.</p>
                )}
                <label className={styles.field}>Note (facultative)
                  <input className={styles.input} maxLength={500} value={activityForm.note} onChange={(event) => setActivityForm({ ...activityForm, note: event.target.value })} />
                </label>
              </div>
              <div className={styles.actions} style={{ marginTop: 12 }}>
                <button className={styles.button} type="submit" disabled={busy || Boolean(selectedTeacher.archived_at)}>{busy ? "Enregistrement…" : editingActivityId ? "Enregistrer la correction" : "Enregistrer l’activité"}</button>
                {editingActivityId && <button className={styles.buttonSecondary} type="button" onClick={() => {
                  setEditingActivityId("");
                  setActivityForm({
                    activity_date: TODAY, course_id: "", attendance_status: "present",
                    subject: "", classe_id: "", hours: "", note: "",
                  });
                }}>Annuler la correction</button>}
              </div>
            </form>
            <p className={styles.hint}>Les activités libres et les séances présentes n’entrent dans le salaire qu’après validation. Les heures d’un mois finalisé sont verrouillées.</p>
          </div>

          <div className={styles.panel}>
            <h2 className={styles.panelTitle}>Historique des activités</h2>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>Date</th><th>Matière</th><th>Classe</th><th>Heures (effectuées / prévues)</th><th>Note</th><th>État</th><th>Action</th></tr></thead>
                <tbody>
                  {activities.map((activity) => (
                    <tr key={activity.id}>
                      <td>{activity.activity_date}</td>
                      <td className={styles.name}>{activity.subject}</td>
                      <td>{activity.classes?.nom ?? "—"}</td>
                      <td>{activity.course_id
                        ? `${Number(activity.hours).toFixed(2)} / ${Number(activity.planned_hours).toFixed(2)} h`
                        : `${Number(activity.hours).toFixed(2)} h`}</td>
                      <td>{activity.note ?? "—"}</td>
                      <td><span className={activity.validated ? styles.status : styles.statusWarning}>
                        {activity.attendance_status === "cancelled" ? "Annulée" : activity.attendance_status === "absent" ? "Absence" : "Présence"}
                        {" · "}{activity.validated ? "validée" : "à valider"}
                      </span></td>
                      <td>{activity.validated ? "—" : <div className={styles.actions}>
                        <button className={styles.buttonSecondary} type="button" onClick={() => void validateActivity(activity)}>Valider</button>
                        <button className={styles.buttonSecondary} type="button" onClick={() => {
                          setEditingActivityId(activity.id);
                          setActivityForm({
                            activity_date: activity.activity_date,
                            course_id: activity.course_id ?? "",
                            attendance_status: activity.attendance_status,
                            subject: activity.course_id ? "" : activity.subject,
                            classe_id: activity.course_id ? "" : activity.classe_id ?? "",
                            hours: String(activity.hours),
                            note: activity.note ?? "",
                          });
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}>Corriger</button>
                      </div>}</td>
                    </tr>
                  ))}
                  {activities.length === 0 && <tr><td colSpan={7} className={styles.empty}>Aucune activité enregistrée.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className={styles.pagination}>
              <span>{activityTotal} activités · page {activityPage}</span>
              <div className={styles.actions}>
                <button className={styles.buttonSecondary} type="button" disabled={activityPage <= 1} onClick={() => setActivityPage((page) => page - 1)}>Précédent</button>
                <button className={styles.buttonSecondary} type="button" disabled={activityPage * 50 >= activityTotal} onClick={() => setActivityPage((page) => page + 1)}>Suivant</button>
              </div>
            </div>
          </div>
        </>
      )}

      <div className={styles.panel}>
        <h2 className={styles.panelTitle}>Calcul mensuel des salaires</h2>
        <div className={styles.toolbar}>
          <label className={styles.field} style={{ maxWidth: 220 }}>Mois de paie
            <input className={styles.input} type="month" max={CURRENT_MONTH} value={month} onChange={(event) => setMonth(event.target.value)} />
          </label>
          <label className={styles.field} style={{ maxWidth: 240 }}>Enseignant
            <select className={styles.select} value={payrollTeacherId} onChange={(event) => setPayrollTeacherId(event.target.value)}>
              <option value="">Tous les enseignants</option>
              {(payroll?.rows ?? []).map((row) => (
                <option key={row.teacher_id} value={row.teacher_id}>{row.teacher_name}</option>
              ))}
            </select>
          </label>
          <label className={styles.field} style={{ maxWidth: 240 }}>Classe
            <select className={styles.select} value={payrollClassId} onChange={(event) => setPayrollClassId(event.target.value)}>
              <option value="">Toutes les classes</option>
              {filteredClasses.map((classOption) => (
                <option key={classOption.id} value={classOption.id}>{classOption.nom}</option>
              ))}
            </select>
          </label>
          <button className={styles.buttonSecondary} type="button" onClick={() => void loadPayroll()}>Actualiser le calcul</button>
          <button className={styles.button} type="button" disabled={busy || currentPayrollMonth || !payroll || payroll.finalized} onClick={() => void finalizePayroll()}>
            {payroll?.finalized ? "Paie finalisée" : "Finaliser la paie"}
          </button>
        </div>
        <p className={styles.hint}>Salaire = heures réellement enseignées et validées × tarif horaire (tarif pour 2 h ÷ 2). Les activités en attente, absences et annulations sont exclues. Le taux est calculé jusqu’à hier selon l’emploi du temps actif : les présences validées sont rapportées aux séances planifiées terminées, hors annulations validées. Une séance non enregistrée ou en attente reste au dénominateur sans compter comme présence. Une séance partielle validée compte comme présente, mais seules les heures réellement effectuées sont payées. Le montant final est arrondi au GNF. La finalisation n’est possible qu’après la clôture du mois et rend le relevé immuable.</p>
        <p className={styles.hint}>Les filtres limitent le récapitulatif affiché ; la finalisation enregistre toujours le mois complet pour tous les enseignants et toutes les classes.</p>
        {payroll?.finalized && <p className={styles.success} role="status">Relevé finalisé le {payroll.rows[0]?.finalized_at ? new Date(payroll.rows[0].finalized_at).toLocaleDateString("fr-FR") : "—"}.</p>}
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Enseignant</th><th>Heures validées</th><th>Tarif / 2 h</th><th>Tarif / h</th><th>Salaire {payroll?.finalized ? "final" : "estimé"}</th></tr></thead>
            <tbody>
              {payrollRows.map((row) => (
                <tr key={row.teacher_id}>
                  <td className={styles.name}>{row.teacher_name}</td>
                  <td>{Number(row.total_hours).toFixed(2)} h</td>
                  <td>{formatGnf(Number(row.rate_per_2_hours_gnf))}</td>
                  <td>{formatHourlyGnf(row.rate_per_2_hours_gnf)}</td>
                  <td className={styles.name}>{formatGnf(Number(row.salary_gnf))}</td>
                </tr>
              ))}
              {payroll && payrollRows.length === 0 && <tr><td colSpan={5} className={styles.empty}>Aucun enseignant actif pour cette période.</td></tr>}
            </tbody>
          </table>
        </div>
        <h3 className={styles.panelTitle} style={{ marginTop: 20 }}>Taux de présence par classe</h3>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Classe</th><th>Séances honorées</th><th>Séances prévues</th><th>Annulations exclues</th><th>Taux</th></tr></thead>
            <tbody>
              {(payroll?.classAttendance ?? []).map((row) => (
                <tr key={row.classe_id}>
                  <td className={styles.name}>{row.class_name}</td>
                  <td>{row.honored_sessions}</td>
                  <td>{row.planned_sessions}</td>
                  <td>{row.cancelled_sessions}</td>
                  <td className={styles.name}>{row.attendance_rate_percent === null
                    ? "—"
                    : `${row.attendance_rate_percent.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`}</td>
                </tr>
              ))}
              {payroll && payroll.classAttendance.length === 0 && (
                <tr><td colSpan={5} className={styles.empty}>Aucune séance terminée planifiée pour cette période.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
