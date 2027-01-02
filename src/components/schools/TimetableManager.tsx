"use client";

import { useMemo, useState, type CSSProperties } from "react";
import styles from "./TimetableManager.module.css";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";

type ClassOpt = { id: string; label: string };
type TeacherOpt = { id: string; label: string };
type Room = { id: string; name: string; capacity: number | null; location: string | null };
type Course = { id: string; nom: string; classe_id: string; salle: string | null; jour_semaine: number; heure_debut: string; heure_fin: string; enseignant: string | null; teacher_id: string | null };

const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

function errMsg(code?: string) {
  const map: Record<string, string> = {
    conflit_horaire: "Conflit d'horaire détecté (classe, enseignant ou salle).",
    conflit_horaire_concurrent: "Conflit détecté (modification concurrente).",
    champs_invalides: "Champs invalides.",
    permission_requise: "Permission refusée.",
    trop_de_requetes: "Trop de requêtes, réessayez.",
    salle_deja_existante: "Cette salle existe déjà.",
    fonctionnalite_non_deployee: "Fonctionnalité non déployée (migration requise).",
  };
  return map[code ?? ""] ?? "Une erreur est survenue.";
}

export default function TimetableManager({ slug, canManage, classes, teachers, rooms: initialRooms, initialCourses }: {
  slug: string; canManage: boolean; classes: ClassOpt[]; teachers: TeacherOpt[]; rooms: Room[]; initialCourses: Course[];
}) {
  const [courses, setCourses] = useState<Course[]>(initialCourses);
  const [rooms, setRooms] = useState<Room[]>(initialRooms);
  const [view, setView] = useState<"class" | "teacher" | "room">("class");
  const [selectedClass, setSelectedClass] = useState(classes[0]?.id ?? "");
  const [selectedTeacher, setSelectedTeacher] = useState(teachers[0]?.id ?? "");
  const [selectedRoom, setSelectedRoom] = useState(initialRooms[0]?.name ?? "");
  const [message, setMessage] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [editing, setEditing] = useState<Course | null>(null);
  const [form, setForm] = useState({ nom: "", classe_id: classes[0]?.id ?? "", jour_semaine: "0", heure_debut: "08:00", heure_fin: "10:00", salle: "", teacher_id: "" });
  const [roomForm, setRoomForm] = useState({ name: "", capacity: "", location: "" });
  // Disposition 2 : formulaires en feuille, suppression confirmée,
  // actions de créneau dans le menu … — rien versé sur l'écran.
  const [showCourseForm, setShowCourseForm] = useState(false);
  const [showRooms, setShowRooms] = useState(false);
  const [deleting, setDeleting] = useState<Course | null>(null);

  const filtered = useMemo(() => {
    return courses.filter((c) => {
      if (view === "class") return selectedClass ? c.classe_id === selectedClass : true;
      if (view === "teacher") return selectedTeacher ? c.teacher_id === selectedTeacher : false;
      return selectedRoom ? (c.salle ?? "") === selectedRoom : false;
    }).sort((a, b) => a.jour_semaine - b.jour_semaine || a.heure_debut.localeCompare(b.heure_debut));
  }, [courses, view, selectedClass, selectedTeacher, selectedRoom]);

  const byDay = useMemo(() => {
    const map = new Map<number, Course[]>();
    for (const c of filtered) {
      const list = map.get(c.jour_semaine) ?? [];
      list.push(c);
      map.set(c.jour_semaine, list);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [filtered]);

  function startEdit(course: Course) {
    setEditing(course);
    setShowCourseForm(true);
    setForm({ nom: course.nom, classe_id: course.classe_id, jour_semaine: String(course.jour_semaine), heure_debut: course.heure_debut, heure_fin: course.heure_fin, salle: course.salle ?? "", teacher_id: course.teacher_id ?? "" });
    setMessage(null);
  }
  function resetForm() {
    setEditing(null);
    setForm({ nom: "", classe_id: selectedClass || classes[0]?.id || "", jour_semaine: "0", heure_debut: "08:00", heure_fin: "10:00", salle: "", teacher_id: selectedTeacher || "" });
  }

  async function saveCourse(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const payload = { nom: form.nom, classe_id: form.classe_id, jour_semaine: Number(form.jour_semaine), heure_debut: form.heure_debut, heure_fin: form.heure_fin, salle: form.salle || null, teacher_id: form.teacher_id || null };
    const url = editing ? `/api/schools/${encodeURIComponent(slug)}/courses/${encodeURIComponent(editing.id)}` : `/api/schools/${encodeURIComponent(slug)}/courses`;
    const res = await fetch(url, { method: editing ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const body = await res.json() as { error?: string; detail?: string; course?: Course };
    if (!res.ok) { setMessage({ kind: "error", text: body.detail || errMsg(body.error) }); return; }
    const saved = body.course as Course;
    setCourses((prev) => editing ? prev.map((c) => c.id === saved.id ? saved : c) : [...prev, saved]);
    setMessage({ kind: "success", text: editing ? "Horaire modifié. Notification envoyée." : "Cours ajouté à l'emploi du temps." });
    resetForm();
    setShowCourseForm(false);
  }

  async function removeCourse(id: string) {
    setMessage(null);
    // Archivage doux via PATCH (la suppression définitive exige une
    // confirmation renforcée et détruit l'historique).
    const res = await fetch(`/api/schools/${encodeURIComponent(slug)}/courses/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ archived: true }) });
    const body = await res.json() as { error?: string };
    if (!res.ok) { setMessage({ kind: "error", text: errMsg(body.error) }); return; }
    setCourses((prev) => prev.filter((c) => c.id !== id));
    setDeleting(null);
    setMessage({ kind: "success", text: "Créneau supprimé. Notification envoyée." });
  }

  async function addRoom(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const res = await fetch(`/api/schools/${encodeURIComponent(slug)}/rooms`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: roomForm.name, capacity: roomForm.capacity ? Number(roomForm.capacity) : null, location: roomForm.location || null }) });
    const body = await res.json() as { error?: string; room?: Room };
    if (!res.ok) { setMessage({ kind: "error", text: errMsg(body.error) }); return; }
    if (body.room) setRooms((prev) => [...prev, body.room!].sort((a, b) => a.name.localeCompare(b.name)));
    setRoomForm({ name: "", capacity: "", location: "" });
    setMessage({ kind: "success", text: "Salle ajoutée." });
  }

  const classLabel = (id: string) => classes.find((c) => c.id === id)?.label ?? "Classe";
  const teacherLabel = (id: string | null) => teachers.find((t) => t.id === id)?.label ?? null;

  return (
    <div className={styles.wrap}>
      <div className={styles.header}>
        <h2 className={styles.title}>Emploi du temps</h2>
        {canManage ? (
          <div className={styles.headerActions}>
            <ActionMenu
              label="Plus d'actions"
              items={[{ label: "Gérer les salles…", onSelect: () => setShowRooms(true) }]}
            />
            <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => { resetForm(); setShowCourseForm(true); }}>+ Créneau</button>
          </div>
        ) : null}
      </div>
      {message ? <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? styles.error : styles.success}>{message.text}</p> : null}

      <div className={styles.card}>
        <div className={styles.tabs} role="tablist" aria-label="Vue de l'emploi du temps">
          <button type="button" role="tab" aria-selected={view === "class"} className={`${styles.tab} ${view === "class" ? styles.tabActive : ""}`} onClick={() => setView("class")}>Par classe</button>
          <button type="button" role="tab" aria-selected={view === "teacher"} className={`${styles.tab} ${view === "teacher" ? styles.tabActive : ""}`} onClick={() => setView("teacher")}>Par enseignant</button>
          <button type="button" role="tab" aria-selected={view === "room"} className={`${styles.tab} ${view === "room" ? styles.tabActive : ""}`} onClick={() => setView("room")}>Par salle</button>
        </div>
        <div className={styles.toolbar}>
          {view === "class" ? (
            <label className={styles.field}>Classe<select value={selectedClass} onChange={(e) => setSelectedClass(e.target.value)}>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
          ) : view === "teacher" ? (
            <label className={styles.field}>Enseignant<select value={selectedTeacher} onChange={(e) => setSelectedTeacher(e.target.value)}><option value="">Sélectionner</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
          ) : (
            <label className={styles.field}>Salle<select value={selectedRoom} onChange={(e) => setSelectedRoom(e.target.value)}><option value="">Sélectionner</option>{rooms.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}</select></label>
          )}
        </div>
      </div>

      <div className={styles.grid}>
        {byDay.length === 0 ? (
          <div className={styles.card}>
            <EmptyState
              title="Aucun créneau pour cette vue"
              description={canManage ? "Ajoute le premier créneau avec le bouton + Créneau." : "Les créneaux apparaîtront ici dès qu'ils seront programmés."}
              action={canManage ? <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => { resetForm(); setShowCourseForm(true); }}>+ Créneau</button> : undefined}
            />
          </div>
        ) : byDay.map(([day, slots], dayIndex) => (
          <section key={day} className={`${styles.day} u-cascade-row`} style={{ "--u-cascade-index": Math.min(dayIndex, 8) } as CSSProperties}>
            <div className={styles.dayHeader}>{DAYS[day] ?? `Jour ${day + 1}`}</div>
            <div className={styles.slots}>
              {slots.map((c, slotIndex) => (
                <div key={c.id} className={`${styles.slot} u-cascade-row`} style={{ "--u-cascade-index": Math.min(slotIndex, 8) } as CSSProperties}>
                  <div className={styles.time}>{c.heure_debut} – {c.heure_fin}</div>
                  <div>
                    <div><strong>{c.nom}</strong></div>
                    <div className={styles.meta}>{classLabel(c.classe_id)}{c.enseignant || teacherLabel(c.teacher_id) ? ` · ${c.enseignant || teacherLabel(c.teacher_id)}` : ""}{c.salle ? ` · Salle ${c.salle}` : ""}</div>
                  </div>
                  {canManage ? (
                    <ActionMenu
                      label={`Actions pour ${c.nom}`}
                      items={[
                        { label: "Modifier…", onSelect: () => startEdit(c) },
                        { label: "Supprimer…", danger: true, onSelect: () => setDeleting(c) },
                      ]}
                    />
                  ) : <div />}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      {canManage ? (
        <Modal
          isOpen={showCourseForm}
          onClose={() => { setShowCourseForm(false); resetForm(); }}
          title={editing ? "Modifier un créneau" : "Ajouter un créneau"}
          description="Les conflits classe/enseignant/salle sont bloqués automatiquement."
          size="md"
        >
          {message?.kind === "error" ? <p role="alert" className={styles.error}>{message.text}</p> : null}
          <form className={styles.form} onSubmit={(e) => void saveCourse(e)}>
            <label className={styles.field}>Cours<input value={form.nom} onChange={(e) => setForm((p) => ({ ...p, nom: e.target.value }))} required maxLength={120} /></label>
            <label className={styles.field}>Classe<select value={form.classe_id} onChange={(e) => setForm((p) => ({ ...p, classe_id: e.target.value }))} required>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
            <label className={styles.field}>Jour<select value={form.jour_semaine} onChange={(e) => setForm((p) => ({ ...p, jour_semaine: e.target.value }))}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
            <label className={styles.field}>Début<input type="time" value={form.heure_debut} onChange={(e) => setForm((p) => ({ ...p, heure_debut: e.target.value }))} required /></label>
            <label className={styles.field}>Fin<input type="time" value={form.heure_fin} onChange={(e) => setForm((p) => ({ ...p, heure_fin: e.target.value }))} required /></label>
            <label className={styles.field}>Enseignant<select value={form.teacher_id} onChange={(e) => setForm((p) => ({ ...p, teacher_id: e.target.value }))}><option value="">—</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
            <label className={styles.field}>Salle<input value={form.salle} onChange={(e) => setForm((p) => ({ ...p, salle: e.target.value }))} list="rooms-list" placeholder="Ex: A101" maxLength={64} /></label>
            <datalist id="rooms-list">{rooms.map((r) => <option key={r.id} value={r.name} />)}</datalist>
            <div className={styles.actions}>
              <button type="button" className={styles.btn} onClick={() => { setShowCourseForm(false); resetForm(); }}>Annuler</button>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`}>{editing ? "Enregistrer" : "Ajouter"}</button>
            </div>
          </form>
          <p className={styles.notice}>Les modifications envoient une notification.</p>
        </Modal>
      ) : null}

      {canManage ? (
        <Modal isOpen={showRooms} onClose={() => setShowRooms(false)} title="Salles" description="Les salles proposées dans les créneaux." size="md">
          {message?.kind === "error" ? <p role="alert" className={styles.error}>{message.text}</p> : null}
          <form className={styles.form} onSubmit={(e) => void addRoom(e)}>
            <label className={styles.field}>Nom<input value={roomForm.name} onChange={(e) => setRoomForm((p) => ({ ...p, name: e.target.value }))} required maxLength={80} /></label>
            <label className={styles.field}>Capacité<input type="number" min={1} value={roomForm.capacity} onChange={(e) => setRoomForm((p) => ({ ...p, capacity: e.target.value }))} /></label>
            <label className={styles.field}>Emplacement<input value={roomForm.location} onChange={(e) => setRoomForm((p) => ({ ...p, location: e.target.value }))} maxLength={120} /></label>
            <div className={styles.actions}><button type="submit" className={`${styles.btn} ${styles.btnPrimary}`}>Ajouter la salle</button></div>
          </form>
          <div className={styles.tableWrap}>
            <table className={styles.table}><thead><tr><th>Salle</th><th>Capacité</th><th>Emplacement</th></tr></thead><tbody>
              {rooms.length === 0 ? <tr><td colSpan={3}>Aucune salle.</td></tr> : rooms.map((r) => <tr key={r.id}><td>{r.name}</td><td>{r.capacity ?? "—"}</td><td>{r.location ?? "—"}</td></tr>)}
            </tbody></table>
          </div>
        </Modal>
      ) : null}

      <Modal isOpen={deleting !== null} onClose={() => setDeleting(null)} title="Supprimer ce créneau ?" size="sm">
        {deleting ? (
          <div className={styles.wrap}>
            <p className={styles.notice}>
              {deleting.nom} · {DAYS[deleting.jour_semaine] ?? ""} {deleting.heure_debut} – {deleting.heure_fin}.
              Le créneau quitte l&apos;emploi du temps et une notification part.
            </p>
            <div className={styles.actions}>
              <button type="button" className={styles.btn} onClick={() => setDeleting(null)}>Conserver</button>
              <button type="button" className={`${styles.btn} ${styles.btnDanger}`} onClick={() => void removeCourse(deleting.id)}>Supprimer</button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
