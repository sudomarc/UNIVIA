"use client";

import Image from "next/image";
import Link from "next/link";
import QRCode from "qrcode";
import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import {
  DEMO1_DATE,
  DEMO1_FINANCE_EXPENSES,
  DEMO1_FINANCE_PAYMENTS,
  DEMO1_FINANCE_SUMMARY,
  DEMO1_INITIAL_STATE,
  DEMO1_ROLE_LABELS,
  DEMO1_SCHOOL_NAME,
  DEMO1_STORAGE_KEY,
  type Demo1Attendance,
  type Demo1Role,
  type Demo1State,
  type Demo1Student,
  type Demo1User,
} from "@/lib/demo1-fixtures";
import {
  DEMO1_PARITY_INITIAL_STATE,
  DEMO1_PARITY_STORAGE_KEY,
  type Demo1ParityState,
} from "@/lib/demo1-parity";
import {
  Demo1ActionInboxSection,
  Demo1AdmissionsSection,
  Demo1DormantModulesSection,
  Demo1FinanceParity,
  Demo1PlatformSection,
  Demo1ReportingSection,
  Demo1ScolariteSection,
  Demo1StudentPortalSection,
  Demo1TeachingSection,
  type Demo1ParityHandlers,
} from "./Demo1ParitySections";
import {
  demo1AssignableRoles,
  demo1AssignedCourses,
  demo1CanAccessSection,
  demo1CanManageProfile,
  demo1CanPerform,
  demo1CanReadFinanceDetails,
  demo1CanReadFinanceSummary,
  demo1CanUpdateAttendance,
  type Demo1Section,
} from "@/lib/demo1-permissions";
import styles from "./Demo1Workspace.module.css";

type Section = Demo1Section;
type AcademicTab = "classes" | "courses";
type StudentPhoto = "/students/verifycheck-student-boy.png" | "/students/verifycheck-student-girl.png";

const NAV_ITEMS: Array<{ id: Section; label: string }> = [
  { id: "overview", label: "Vue générale" },
  { id: "students", label: "Élèves" },
  { id: "academic", label: "Classes & cours" },
  { id: "attendance", label: "Présences" },
  { id: "cards", label: "Cartes QR" },
  { id: "team", label: "Équipe & profils" },
  { id: "finance", label: "Comptabilité" },
  { id: "admissions", label: "Admissions" },
  { id: "scolarite", label: "Scolarité" },
  { id: "teaching", label: "Mes séances" },
  { id: "student-portal", label: "Portail Étudiant" },
  { id: "reporting", label: "Reporting KPI" },
  { id: "platform", label: "Plateforme SaaS (démo)" },
  { id: "dormant-modules", label: "Modules dormants" },
];

function readDemoState(): Demo1State {
  if (typeof window === "undefined") return DEMO1_INITIAL_STATE;
  try {
    const raw = window.localStorage.getItem(DEMO1_STORAGE_KEY);
    if (!raw) return DEMO1_INITIAL_STATE;
    const parsed = JSON.parse(raw) as Partial<Demo1State>;
    if (
      Array.isArray(parsed.students) &&
      Array.isArray(parsed.classes) &&
      Array.isArray(parsed.courses) &&
      Array.isArray(parsed.users) &&
      Array.isArray(parsed.attendance)
    ) {
      return {
        students: parsed.students,
        classes: parsed.classes,
        courses: parsed.courses,
        users: parsed.users,
        attendance: parsed.attendance,
      };
    }
  } catch {
    // A damaged local demo snapshot must not prevent the demo from opening.
  }
  return DEMO1_INITIAL_STATE;
}

let demo1Snapshot: Demo1State | null = null;
const demo1Subscribers = new Set<() => void>();

function getDemo1Snapshot(): Demo1State {
  if (typeof window === "undefined") return DEMO1_INITIAL_STATE;
  if (demo1Snapshot === null) demo1Snapshot = readDemoState();
  return demo1Snapshot;
}

function getDemo1ServerSnapshot(): Demo1State {
  return DEMO1_INITIAL_STATE;
}

function subscribeDemo1(listener: () => void) {
  demo1Subscribers.add(listener);
  const handleStorage = () => {
    demo1Snapshot = null;
    listener();
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    demo1Subscribers.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function updateDemo1Snapshot(updater: (current: Demo1State) => Demo1State): boolean {
  const next = updater(getDemo1Snapshot());
  demo1Snapshot = next;
  let persisted = true;
  try {
    window.localStorage.setItem(DEMO1_STORAGE_KEY, JSON.stringify(next));
  } catch {
    persisted = false;
  }
  demo1Subscribers.forEach((listener) => listener());
  return persisted;
}

let paritySnapshot: Demo1ParityState | null = null;
const paritySubscribers = new Set<() => void>();

function readParityState(): Demo1ParityState {
  if (typeof window === "undefined") return DEMO1_PARITY_INITIAL_STATE;
  try {
    const raw = window.localStorage.getItem(DEMO1_PARITY_STORAGE_KEY);
    if (!raw) return DEMO1_PARITY_INITIAL_STATE;
    const parsed = JSON.parse(raw) as Partial<Demo1ParityState>;
    return {
      actionDecisions: parsed.actionDecisions ?? {},
      studentRequests: Array.isArray(parsed.studentRequests) ? parsed.studentRequests : [],
      announcements: Array.isArray(parsed.announcements) ? parsed.announcements : [],
      scolariteActions: Array.isArray(parsed.scolariteActions) ? parsed.scolariteActions : [],
      cashClosure: typeof parsed.cashClosure === "string" ? parsed.cashClosure : null,
      homework: Array.isArray(parsed.homework) ? parsed.homework : [],
      candidateActions: Array.isArray(parsed.candidateActions) ? parsed.candidateActions : [],
      paymentDecisions: parsed.paymentDecisions ?? {},
      scholarshipDecisions: parsed.scholarshipDecisions ?? {},
      candidateDecisions: parsed.candidateDecisions ?? {},
      gradeEntries: parsed.gradeEntries ?? {},
      sessionLogEntries: Array.isArray(parsed.sessionLogEntries) ? parsed.sessionLogEntries : [],
    };
  } catch {
    // A damaged local parity snapshot must not prevent the demo from opening.
    return DEMO1_PARITY_INITIAL_STATE;
  }
}

function getParitySnapshot(): Demo1ParityState {
  if (typeof window === "undefined") return DEMO1_PARITY_INITIAL_STATE;
  if (paritySnapshot === null) paritySnapshot = readParityState();
  return paritySnapshot;
}

function getParityServerSnapshot(): Demo1ParityState {
  return DEMO1_PARITY_INITIAL_STATE;
}

function subscribeParity(listener: () => void) {
  paritySubscribers.add(listener);
  const handleStorage = () => {
    paritySnapshot = null;
    listener();
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    paritySubscribers.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function updateParitySnapshot(updater: (current: Demo1ParityState) => Demo1ParityState): boolean {
  const next = updater(getParitySnapshot());
  paritySnapshot = next;
  let persisted = true;
  try {
    window.localStorage.setItem(DEMO1_PARITY_STORAGE_KEY, JSON.stringify(next));
  } catch {
    persisted = false;
  }
  paritySubscribers.forEach((listener) => listener());
  return persisted;
}

function makeId(prefix: string) {
  return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "");
}

function SectionTitle({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className={styles.sectionTitle}>
      <div>
        <p className={styles.eyebrow}>{eyebrow}</p>
        <h1>{title}</h1>
        <p className={styles.sectionDescription}>{description}</p>
      </div>
      {action ? <div className={styles.sectionAction}>{action}</div> : null}
    </div>
  );
}

function Metric({ label, value, detail }: { label: string; value: string | number; detail: string }) {
  return (
    <article className={styles.metric}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}

function DemoBanner({ onReset, canReset }: { onReset: () => void; canReset: boolean }) {
  return (
    <div className={styles.demoBanner} role="status">
      <span className={styles.demoIndicator} />
      <div>
        <strong>Environnement fictif — Demo 1</strong>
        <span>
          Modifications conservées uniquement dans ce navigateur. Aucun compte Auth, aucune ligne Supabase et aucun fichier réel ne sont modifiés.
        </span>
      </div>
      {canReset ? (
        <button type="button" onClick={onReset}>
          Réinitialiser la démo
        </button>
      ) : null}
    </div>
  );
}

export default function Demo1Workspace() {
  const demoState = useSyncExternalStore(subscribeDemo1, getDemo1Snapshot, getDemo1ServerSnapshot);
  const { students, classes, courses, users, attendance } = demoState;
  const [activeRole, setActiveRole] = useState<Demo1Role>("director");
  const [activeSection, setActiveSection] = useState<Section>("overview");
  const [academicTab, setAcademicTab] = useState<AcademicTab>("classes");
  const [studentSearch, setStudentSearch] = useState("");
  const [showStudentForm, setShowStudentForm] = useState(false);
  const [showClassForm, setShowClassForm] = useState(false);
  const [showCourseForm, setShowCourseForm] = useState(false);
  const [showUserForm, setShowUserForm] = useState(false);
  const [qrCodes, setQrCodes] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [storageAvailable, setStorageAvailable] = useState(true);
  const parityState = useSyncExternalStore(subscribeParity, getParitySnapshot, getParityServerSnapshot);

  function commitParityState(updater: (current: Demo1ParityState) => Demo1ParityState) {
    setStorageAvailable(updateParitySnapshot(updater));
  }

  const parityHandlers: Demo1ParityHandlers = {
    onCandidateAction: (label) => {
      commitParityState((current) => ({
        ...current,
        candidateActions: [...current.candidateActions, label],
      }));
    },
    onHomework: (label) => {
      commitParityState((current) => ({
        ...current,
        homework: [...current.homework, label],
      }));
    },
    onCashClosure: () => {
      commitParityState((current) => ({
        ...current,
        cashClosure: "Journée clôturée (simulation locale) — écart 0 GNF",
      }));
    },
    onScolariteAction: (label) => {
      commitParityState((current) => ({
        ...current,
        scolariteActions: [...current.scolariteActions, label],
      }));
    },
    onAnnouncement: (title) => {
      commitParityState((current) => ({
        ...current,
        announcements: [...current.announcements, title],
      }));
    },
    onStudentRequest: (label) => {
      commitParityState((current) => ({
        ...current,
        studentRequests: [...current.studentRequests, label],
      }));
    },
    onActionDecision: (itemId, decision) => {
      commitParityState((current) => ({
        ...current,
        actionDecisions: { ...current.actionDecisions, [itemId]: decision },
      }));
    },
    onPaymentDecision: (paymentId, decision) => {
      commitParityState((current) => ({
        ...current,
        paymentDecisions: { ...current.paymentDecisions, [paymentId]: decision },
      }));
      setNotice("Décision comptable simulée localement. Aucun encaissement réel n’a été enregistré.");
    },
    onScholarshipDecision: (requestId, decision) => {
      commitParityState((current) => ({
        ...current,
        scholarshipDecisions: { ...current.scholarshipDecisions, [requestId]: decision },
      }));
      setNotice("Décision de bourse simulée localement par la Direction. Aucun avoir réel n’a été créé.");
    },
    onCandidateDecision: (candidateId, decision) => {
      commitParityState((current) => ({
        ...current,
        candidateDecisions: { ...current.candidateDecisions, [candidateId]: decision },
      }));
      setNotice("Décision d’admission simulée localement. Aucune candidature réelle n’est traitée.");
    },
    onGradeEntry: (rowId, score) => {
      commitParityState((current) => ({
        ...current,
        gradeEntries: { ...current.gradeEntries, [rowId]: score },
      }));
      setNotice("Note saisie en simulation locale. Aucune note serveur n’a été écrite.");
    },
    onLogbookEntry: (entry) => {
      commitParityState((current) => ({
        ...current,
        sessionLogEntries: [...current.sessionLogEntries, entry],
      }));
      setNotice("Entrée de cahier de texte ajoutée localement, sans écriture serveur.");
    },
  };

  function commitDemoState(updater: (current: Demo1State) => Demo1State) {
    setStorageAvailable(updateDemo1Snapshot(updater));
  }

  useEffect(() => {
    let cancelled = false;
    async function buildQrs() {
      const entries = await Promise.all(
        students.map(async (student) => {
          const payload = "UNIVIA-DEMO1:" + student.id;
          const dataUrl = await QRCode.toDataURL(payload, {
            errorCorrectionLevel: "M",
            margin: 1,
            width: 180,
            color: { dark: "#17365d", light: "#ffffff" },
          });
          return [student.id, dataUrl] as const;
        }),
      );
      if (!cancelled) setQrCodes(Object.fromEntries(entries));
    }
    void buildQrs().catch(() => {
      if (!cancelled) setNotice("Certains QR n’ont pas pu être générés. Réessaie depuis les cartes.");
    });
    return () => {
      cancelled = true;
    };
  }, [students]);

  const activeProfile = users.find((user) => user.role === activeRole && user.status === "Actif");
  const assignedCourses = activeRole === "teacher" ? demo1AssignedCourses(activeProfile?.name ?? "", courses) : courses;
  const assignedCourseIds = assignedCourses.map((course) => course.id);
  const assignedClassIds = new Set(assignedCourses.map((course) => course.classId));
  const scopedClasses = activeRole === "teacher" ? classes.filter((schoolClass) => assignedClassIds.has(schoolClass.id)) : classes;
  const scopedStudents = activeRole === "teacher" ? students.filter((student) => assignedClassIds.has(student.classId)) : students;
  const scopedAttendance = activeRole === "teacher" ? attendance.filter((entry) => assignedCourseIds.includes(entry.courseId)) : attendance;
  const canManageStudents = demo1CanPerform(activeRole, "student_create") && demo1CanPerform(activeRole, "student_archive");
  const canManageAcademics = demo1CanPerform(activeRole, "academic_manage");
  const canManageTeam = demo1CanPerform(activeRole, "team_manage");
  const canReset = demo1CanPerform(activeRole, "workspace_reset");
  const canPrintQr = demo1CanPerform(activeRole, "qr_print");
  const visibleNav = NAV_ITEMS.filter((item) => demo1CanAccessSection(activeRole, item.id));
  const classById = useMemo(
    () => new Map(classes.map((schoolClass) => [schoolClass.id, schoolClass])),
    [classes],
  );
  const studentsByClass = useMemo(
    () => scopedStudents.reduce<Record<string, number>>((acc, student) => {
      acc[student.classId] = (acc[student.classId] ?? 0) + 1;
      return acc;
    }, {}),
    [scopedStudents],
  );
  const presentCount = scopedAttendance.filter((item) => item.date === DEMO1_DATE && item.status === "present").length;
  const absentCount = scopedAttendance.filter((item) => item.date === DEMO1_DATE && item.status === "absent").length;
  const pendingCount = scopedAttendance.filter((item) => item.date === DEMO1_DATE && item.status === "pending").length;
  const attendanceRate = scopedAttendance.length ? Math.round((presentCount / scopedAttendance.length) * 100) : 0;
  const selectedSection = visibleNav.some((item) => item.id === activeSection) ? activeSection : visibleNav[0]?.id ?? "overview";
  const visibleStudents = students.filter((student) => {
    const query = studentSearch.trim().toLocaleLowerCase("fr");
    const fullName = student.firstName + " " + student.lastName;
    return (
      !query ||
      fullName.toLocaleLowerCase("fr").includes(query) ||
      student.matricule.toLocaleLowerCase("fr").includes(query) ||
      (classById.get(student.classId)?.name ?? "").toLocaleLowerCase("fr").includes(query)
    );
  });

  function switchRole(role: Demo1Role) {
    setActiveRole(role);
    setActiveSection(role === "accountant" ? "finance" : "overview");
    setShowStudentForm(false);
    setShowClassForm(false);
    setShowCourseForm(false);
    setShowUserForm(false);
    setNotice("Profil simulé : " + DEMO1_ROLE_LABELS[role] + ". Aucun compte de connexion n’a été créé.");
  }

  function resetWorkspace() {
    if (!demo1CanPerform(activeRole, "workspace_reset")) {
      setNotice("Accès refusé : seul le profil Direction peut réinitialiser tout l’espace.");
      return;
    }
    commitDemoState(() => DEMO1_INITIAL_STATE);
    commitParityState(() => DEMO1_PARITY_INITIAL_STATE);
    setStudentSearch("");
    setNotice("Demo 1 a été réinitialisé sur les données fictives initiales.");
  }

  function addStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!demo1CanPerform(activeRole, "student_create")) {
      setNotice("Accès refusé : ce rôle ne peut pas créer de dossier élève.");
      return;
    }
    const form = new FormData(event.currentTarget);
    const firstName = String(form.get("firstName") ?? "").trim();
    const lastName = String(form.get("lastName") ?? "").trim();
    const classId = String(form.get("classId") ?? "");
    const photo = String(form.get("photo") ?? "/students/verifycheck-student-boy.png") as StudentPhoto;
    if (!firstName || !lastName || !classById.has(classId)) return;
    const id = makeId("demo1-student");
    const student: Demo1Student = {
      id,
      matricule: "D1-26-" + String(Date.now()).slice(-6),
      firstName,
      lastName,
      classId,
      status: "Inscrit",
      photo,
      createdAt: DEMO1_DATE,
    };
    commitDemoState((current) => ({
      ...current,
      students: [student, ...current.students],
      attendance: [
        { id: makeId("demo1-attendance"), studentId: id, courseId: courses.find((course) => course.classId === classId)?.id ?? courses[0]?.id ?? "", date: DEMO1_DATE, status: "pending", source: "manual" },
        ...current.attendance,
      ],
    }));
    setShowStudentForm(false);
    event.currentTarget.reset();
    setNotice(firstName + " " + lastName + " a été ajouté à Demo 1 localement.");
  }

  function archiveStudent(student: Demo1Student) {
    if (!demo1CanPerform(activeRole, "student_archive")) {
      setNotice("Accès refusé : ce rôle ne peut pas archiver de dossier élève.");
      return;
    }
    commitDemoState((current) => ({
      ...current,
      students: current.students.filter((item) => item.id !== student.id),
      attendance: current.attendance.filter((item) => item.studentId !== student.id),
    }));
    setNotice(student.firstName + " " + student.lastName + " a été retiré de la liste de démonstration.");
  }

  function addClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!demo1CanPerform(activeRole, "academic_manage")) {
      setNotice("Accès refusé : ce rôle ne peut pas créer de classe.");
      return;
    }
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const level = String(form.get("level") ?? "").trim();
    const program = String(form.get("program") ?? "").trim();
    const capacity = Number(form.get("capacity") ?? 0);
    if (!name || !level || !program || !Number.isFinite(capacity) || capacity < 1) return;
    commitDemoState((current) => ({
      ...current,
      classes: [{ id: makeId("demo1-class"), name, level, program, capacity }, ...current.classes],
    }));
    setShowClassForm(false);
    event.currentTarget.reset();
    setNotice("La classe " + name + " a été ajoutée localement.");
  }

  function addCourse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!demo1CanPerform(activeRole, "academic_manage")) {
      setNotice("Accès refusé : ce rôle ne peut pas créer de cours.");
      return;
    }
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const classId = String(form.get("classId") ?? "");
    const teacher = String(form.get("teacher") ?? "").trim();
    const room = String(form.get("room") ?? "").trim();
    const day = String(form.get("day") ?? "Lundi");
    const start = String(form.get("start") ?? "");
    const end = String(form.get("end") ?? "");
    if (!name || !teacher || !classById.has(classId) || !start || !end || start >= end) return;
    commitDemoState((current) => ({
      ...current,
      courses: [{ id: makeId("demo1-course"), name, classId, teacher, room: room || "À définir", day, start, end }, ...current.courses],
    }));
    setShowCourseForm(false);
    event.currentTarget.reset();
    setNotice("Le cours " + name + " a été ajouté localement.");
  }

  function addUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const role = String(form.get("role") ?? "teacher") as Demo1Role;
    if (!demo1CanPerform(activeRole, "team_manage") || !demo1AssignableRoles(activeRole).includes(role)) {
      setNotice("Accès refusé : tu ne peux pas attribuer ce rôle à un profil.");
      return;
    }
    if (!name || !(role in DEMO1_ROLE_LABELS)) return;
    const email = slugify(name) + "@demo1.univia.test";
    if (users.some((user) => user.email.toLowerCase() === email.toLowerCase())) {
      setNotice("Un profil de démonstration utilise déjà cette adresse.");
      return;
    }
    commitDemoState((current) => ({
      ...current,
      users: [{ id: makeId("demo1-user"), name, email, role, status: "Actif" }, ...current.users],
    }));
    setShowUserForm(false);
    event.currentTarget.reset();
    setNotice(name + " a été ajouté comme profil simulé. Aucun compte Auth n’a été créé.");
  }

  function removeUser(user: Demo1User) {
    if (!demo1CanPerform(activeRole, "team_manage") || !demo1CanManageProfile(activeRole, user.role)) {
      setNotice("Accès refusé : tu ne peux pas gérer ce profil.");
      return;
    }
    commitDemoState((current) => ({
      ...current,
      users: current.users.filter((item) => item.id !== user.id),
    }));
    setNotice(user.name + " a été retiré des profils locaux.");
  }

  function updateAttendance(entry: Demo1Attendance, status: Demo1Attendance["status"]) {
    const student = students.find((item) => item.id === entry.studentId);
    const course = courses.find((item) => item.id === entry.courseId);
    const teacherScopeIsValid = activeRole !== "teacher" || Boolean(student && course && course.classId === student.classId);
    if (!demo1CanUpdateAttendance(activeRole, entry, assignedCourseIds) || !teacherScopeIsValid) {
      setNotice("Accès refusé : ce pointage ne relève pas d’un cours affecté à ce profil.");
      return;
    }
    commitDemoState((current) => ({
      ...current,
      attendance: current.attendance.map((item) => item.id === entry.id ? { ...item, status, source: "manual" } : item),
    }));
    setNotice("Présence locale mise à jour pour " + (student ? student.firstName + " " + student.lastName : "l’élève") + ". Aucune présence serveur n’a été écrite.");
  }

  function printCards() {
    if (!demo1CanPerform(activeRole, "qr_print")) {
      setNotice("Accès refusé : ce rôle ne peut pas imprimer les cartes QR.");
      return;
    }
    window.print();
  }

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <Link className={styles.brand} href="/demo/etablissement-1" aria-label="UNIVIA Demo 1, accueil">
          <span className={styles.brandMark}>U</span>
          <span className={styles.brandText}>
            <strong>UNIVIA</strong>
            <small>Demo 1 · espace fictif</small>
          </span>
        </Link>

        <div className={styles.tenantBlock}>
          <span className={styles.tenantLabel}>ÉTABLISSEMENT</span>
          <strong>{DEMO1_SCHOOL_NAME}</strong>
          <small>Conakry · Guinée · tenant simulé</small>
        </div>

        <nav className={styles.navigation} aria-label="Navigation de Demo 1">
          {visibleNav.map((item) => (
            <button
              key={item.id}
              type="button"
              className={selectedSection === item.id ? styles.navActive : styles.navItem}
              aria-current={selectedSection === item.id ? "page" : undefined}
              onClick={() => {
                setActiveSection(item.id);
                setShowStudentForm(false);
                setShowClassForm(false);
                setShowCourseForm(false);
                setShowUserForm(false);
              }}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className={styles.profileSwitcher}>
          <label htmlFor="demo-role">Profil simulé</label>
          <select id="demo-role" value={activeRole} onChange={(event) => switchRole(event.target.value as Demo1Role)}>
            {Object.entries(DEMO1_ROLE_LABELS).map(([role, label]) => (
              <option key={role} value={role}>{label}</option>
            ))}
          </select>
          <small>Aucun mot de passe · pas de compte Auth</small>
        </div>

        <div className={styles.sidebarFooter}>
          <span>Mode démonstration local</span>
          <strong>v1 · Demo 1</strong>
        </div>
      </aside>

      <div className={styles.workspace}>
        <header className={styles.topbar}>
          <div>
            <span className={styles.breadcrumb}>UNIVIA / Établissements / Demo 1</span>
            <p>{DEMO1_ROLE_LABELS[activeRole]} · {DEMO1_SCHOOL_NAME}</p>
          </div>
          <div className={styles.headerActions}>
            <span className={styles.localStatus}><span /> {storageAvailable ? "Sauvegarde locale active" : "Stockage local indisponible"}</span>
            {canReset ? <button type="button" className={styles.resetButton} onClick={resetWorkspace}>Réinitialiser</button> : null}
          </div>
        </header>

        <main className={styles.main}>
          <DemoBanner onReset={resetWorkspace} canReset={canReset} />
          {storageAvailable ? null : (
            <p className={styles.warning} role="alert">Le navigateur bloque le stockage local. Les changements seront perdus à la fermeture de cette page.</p>
          )}
          {notice ? <p className={styles.notice} role="status">{notice}</p> : null}

          {selectedSection === "overview" && (
            <>
              <SectionTitle
                eyebrow="TABLEAU DE BORD · DEMO 1"
                title="Vue générale"
                description="Suivi synthétique des élèves, de l’organisation académique et des présences fictives."
              />
              <Demo1ActionInboxSection role={activeRole} state={parityState} handlers={parityHandlers} />
              <div className={styles.metrics}>
                {activeRole === "teacher" ? (
                  <>
                    <Metric label="Mes élèves" value={scopedStudents.length} detail="Élèves de mes classes affectées" />
                    <Metric label="Mes classes" value={scopedClasses.length} detail="Classes de mes cours" />
                    <Metric label="Mes cours" value={assignedCourses.length} detail="Affectations personnelles" />
                    <Metric label="Présence de mes cours" value={attendanceRate + " %"} detail={presentCount + " présents · " + absentCount + " absents"} />
                  </>
                ) : activeRole === "registrar" ? (
                  <>
                    <Metric label="Élèves" value={students.length} detail="Dossiers de scolarité" />
                    <Metric label="Classes" value={classes.length} detail="Groupes de l’établissement" />
                    <Metric label="Cours" value={courses.length} detail="Organisation pédagogique" />
                    <Metric label="Dossiers à compléter" value={students.filter((student) => student.status === "Dossier à compléter").length} detail="Suivi de scolarité" />
                  </>
                ) : (
                  <>
                    <Metric label="Élèves inscrits" value={students.length} detail="Dossiers synthétiques" />
                    <Metric label="Classes" value={classes.length} detail="Groupes de démonstration" />
                    <Metric label="Cours" value={courses.length} detail="Emplois du temps fictifs" />
                    <Metric label="Présence du jour" value={attendanceRate + " %"} detail={presentCount + " présents · " + absentCount + " absents"} />
                  </>
                )}
              </div>
              <div className={styles.overviewGrid}>
                <section className={styles.panel}>
                  <div className={styles.panelHeader}>
                    <div><h2>Registre de présence</h2><p>État local du {new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(new Date(DEMO1_DATE + "T12:00:00"))}</p></div>
                    <button type="button" className={styles.textButton} onClick={() => setActiveSection("attendance")}>Ouvrir le registre</button>
                  </div>
                  <div className={styles.registerSummary}>
                    <span><i className={styles.presentDot} />{presentCount} présents</span>
                    <span><i className={styles.absentDot} />{absentCount} absents</span>
                    <span><i className={styles.pendingDot} />{pendingCount} en attente</span>
                  </div>
                  <div className={styles.tableWrap}>
                    <table>
                      <thead><tr><th>Élève</th><th>Classe</th><th>Statut</th></tr></thead>
                      <tbody>
                        {scopedAttendance.slice(0, 6).map((entry) => {
                          const student = students.find((item) => item.id === entry.studentId);
                          return <tr key={entry.id}><td>{student ? student.firstName + " " + student.lastName : "Élève archivé"}</td><td>{student ? classById.get(student.classId)?.name ?? "—" : "—"}</td><td><span className={styles.status + " " + styles[entry.status]}>{entry.status === "present" ? "Présent" : entry.status === "absent" ? "Absent" : "En attente"}</span></td></tr>;
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
                <section className={styles.panel}>
                  <div className={styles.panelHeader}><div><h2>Activité de Demo 1</h2><p>État de l’espace de démonstration</p></div></div>
                  <div className={styles.activityList}>
                    {activeRole === "teacher" ? (
                      <>
                        <div><strong>{assignedCourses.length} cours affectés</strong><span>Uniquement les enseignements attribués à ce profil.</span></div>
                        <div><strong>{scopedStudents.length} élèves suivis</strong><span>Élèves des classes associées à ses cours.</span></div>
                        <div><strong>{scopedAttendance.length} pointages visibles</strong><span>Registre limité aux cours qui lui sont attribués.</span></div>
                      </>
                    ) : activeRole === "registrar" ? (
                      <>
                        <div><strong>{students.length} dossiers de scolarité</strong><span>Gestion des inscriptions et des dossiers fictifs.</span></div>
                        <div><strong>{classes.length} classes organisées</strong><span>Organisation académique de l’établissement.</span></div>
                        <div><strong>{courses.length} cours configurés</strong><span>Emplois du temps de l’établissement.</span></div>
                      </>
                    ) : (
                      <>
                        <div><strong>{users.length} profils simulés</strong><span>Rôles scolaires de l’établissement fictif.</span></div>
                        <div><strong>{students.filter((student) => student.photo).length} portraits de démonstration</strong><span>Images locales fictives déjà présentes dans le dépôt.</span></div>
                        <div><strong>{courses.length} cours configurés</strong><span>Répartition par classe et enseignant fictifs.</span></div>
                      </>
                    )}
                  </div>
                  <p className={styles.helper}>Les données restent dans ce navigateur. Elles ne représentent ni l’Institut Horizon ni l’établissement principal de Production.</p>
                </section>
              </div>
            </>
          )}

          {selectedSection === "students" && (
            <>
              <SectionTitle
                eyebrow="GESTION DES DOSSIERS"
                title="Élèves"
                description="Ajoute, recherche et retire des profils fictifs. Les portraits viennent des ressources locales déjà fournies dans le dépôt."
                action={canManageStudents ? <button type="button" className={styles.primaryButton} onClick={() => setShowStudentForm((current) => !current)}>{showStudentForm ? "Fermer le formulaire" : "Ajouter un élève"}</button> : undefined}
              />
              <div className={styles.metricsCompact}>
                <Metric label="Dossiers" value={students.length} detail="Total de Demo 1" />
                <Metric label="Classes" value={classes.length} detail="Classes fictives" />
                <Metric label="À compléter" value={students.filter((student) => student.status === "Dossier à compléter").length} detail="Exemple de suivi" />
              </div>
              {showStudentForm && canManageStudents && (
                <form className={styles.formPanel} onSubmit={addStudent}>
                  <div className={styles.formHeading}><h2>Créer un dossier fictif</h2><p>Le matricule et le QR sont générés uniquement dans la démo.</p></div>
                  <label>Prénom<input name="firstName" required maxLength={60} placeholder="Ex. Mariama" /></label>
                  <label>Nom<input name="lastName" required maxLength={60} placeholder="Ex. Camara" /></label>
                  <label>Classe<select name="classId" required defaultValue={classes[0]?.id ?? ""}>{classes.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}</select></label>
                  <label>Portrait<select name="photo" defaultValue="/students/verifycheck-student-girl.png"><option value="/students/verifycheck-student-girl.png">Portrait fictif — A</option><option value="/students/verifycheck-student-boy.png">Portrait fictif — B</option></select></label>
                  <button type="submit" className={styles.primaryButton}>Créer le dossier local</button>
                </form>
              )}
              <section className={styles.panel}>
                <div className={styles.listToolbar}>
                  <div><h2>Liste des élèves</h2><p>{visibleStudents.length} résultat(s) · recherche par nom, matricule ou classe</p></div>
                  <input aria-label="Rechercher un élève" value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} placeholder="Rechercher…" />
                </div>
                <div className={styles.tableWrap}>
                  <table>
                    <thead><tr><th>Élève</th><th>Matricule fictif</th><th>Classe</th><th>Dossier</th><th><span className={styles.srOnly}>Actions</span></th></tr></thead>
                    <tbody>
                      {visibleStudents.map((student) => (
                        <tr key={student.id}>
                          <td><span className={styles.studentCell}><Image src={student.photo} width={38} height={38} alt={"Portrait fictif de " + student.firstName + " " + student.lastName} /> <strong>{student.firstName} {student.lastName}</strong></span></td>
                          <td className={styles.mono}>{student.matricule}</td>
                          <td>{classById.get(student.classId)?.name ?? "Classe retirée"}</td>
                          <td><span className={styles.status + " " + (student.status === "Inscrit" ? styles.present : styles.pending)}>{student.status}</span></td>
                          <td>{canManageStudents ? <button type="button" className={styles.dangerLink} onClick={() => archiveStudent(student)} aria-label={"Retirer " + student.firstName + " " + student.lastName}>Retirer</button> : <span className={styles.helper}>Lecture seule</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {visibleStudents.length === 0 ? <p className={styles.emptyState}>Aucun élève ne correspond à cette recherche.</p> : null}
                </div>
              </section>
            </>
          )}

          {selectedSection === "academic" && (
            <>
              <SectionTitle
                eyebrow="ORGANISATION PÉDAGOGIQUE"
                title="Classes & cours"
                description="Organise les groupes et les enseignements de Demo 1 sans modifier la base UNIVIA."
              />
              <div className={styles.tabs} role="tablist" aria-label="Gestion académique">
                <button type="button" role="tab" aria-selected={academicTab === "classes"} className={academicTab === "classes" ? styles.tabActive : ""} onClick={() => setAcademicTab("classes")}>Classes ({scopedClasses.length})</button>
                <button type="button" role="tab" aria-selected={academicTab === "courses"} className={academicTab === "courses" ? styles.tabActive : ""} onClick={() => setAcademicTab("courses")}>Cours ({assignedCourses.length})</button>
              </div>
              {academicTab === "classes" ? (
                <>
                  <div className={styles.inlineAction}><div><h2>Classes de démonstration</h2><p>Les effectifs sont calculés depuis les dossiers fictifs.</p></div>{canManageAcademics ? <button type="button" className={styles.primaryButton} onClick={() => setShowClassForm((current) => !current)}>{showClassForm ? "Fermer" : "Ajouter une classe"}</button> : null}</div>
                  {showClassForm && canManageAcademics && <form className={styles.formPanel} onSubmit={addClass}>
                    <div className={styles.formHeading}><h2>Nouvelle classe</h2><p>Création locale à Demo 1.</p></div>
                    <label>Nom de la classe<input name="name" required maxLength={80} placeholder="Licence 1 Informatique" /></label>
                    <label>Niveau<input name="level" required maxLength={40} placeholder="Licence 1" /></label>
                    <label>Formation<input name="program" required maxLength={60} placeholder="Informatique" /></label>
                    <label>Capacité indicative<input name="capacity" type="number" min="1" max="500" defaultValue="35" required /></label>
                    <button type="submit" className={styles.primaryButton}>Ajouter la classe</button>
                  </form>}
                  <div className={styles.classGrid}>
                    {scopedClasses.map((schoolClass) => <article key={schoolClass.id} className={styles.classCard}>
                      <span>{schoolClass.program}</span><h3>{schoolClass.name}</h3><p>{schoolClass.level}</p>
                      <div><strong>{studentsByClass[schoolClass.id] ?? 0}</strong><small> / {schoolClass.capacity} élèves</small></div>
                      <small>{assignedCourses.filter((course) => course.classId === schoolClass.id).length} cours associés</small>
                    </article>)}
                  </div>
                </>
              ) : (
                <>
                  <div className={styles.inlineAction}><div><h2>Cours programmés</h2><p>Emploi du temps fictif, sans synchronisation serveur.</p></div>{canManageAcademics ? <button type="button" className={styles.primaryButton} onClick={() => setShowCourseForm((current) => !current)}>{showCourseForm ? "Fermer" : "Ajouter un cours"}</button> : null}</div>
                  {showCourseForm && canManageAcademics && <form className={styles.formPanel} onSubmit={addCourse}>
                    <div className={styles.formHeading}><h2>Nouveau cours</h2><p>Le cours sera associé à une classe de Demo 1.</p></div>
                    <label>Intitulé<input name="name" required maxLength={100} placeholder="Méthodologie universitaire" /></label>
                    <label>Classe<select name="classId" defaultValue={classes[0]?.id ?? ""}>{classes.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}</select></label>
                    <label>Enseignant<input name="teacher" required maxLength={80} placeholder="Prénom Nom" /></label>
                    <label>Salle<input name="room" maxLength={30} placeholder="A-204" /></label>
                    <label>Jour<select name="day" defaultValue="Lundi">{["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"].map((day) => <option key={day}>{day}</option>)}</select></label>
                    <label>Début<input name="start" type="time" required defaultValue="08:00" /></label>
                    <label>Fin<input name="end" type="time" required defaultValue="10:00" /></label>
                    <button type="submit" className={styles.primaryButton}>Ajouter le cours</button>
                  </form>}
                  <section className={styles.panel}>
                    <div className={styles.tableWrap}><table><thead><tr><th>Cours</th><th>Classe</th><th>Enseignant fictif</th><th>Salle</th><th>Horaire</th></tr></thead><tbody>
                      {assignedCourses.map((course) => <tr key={course.id}><td><strong>{course.name}</strong></td><td>{classById.get(course.classId)?.name ?? "Classe retirée"}</td><td>{course.teacher}</td><td>{course.room}</td><td>{course.day} · {course.start}–{course.end}</td></tr>)}
                    </tbody></table></div>
                  </section>
                </>
              )}
            </>
          )}

          {selectedSection === "attendance" && (
            <>
              <SectionTitle eyebrow="SUIVI QUOTIDIEN" title="Présences" description="Pointages fictifs du registre local. Les actions ci-dessous ne confirment aucune présence en Production." />
              <div className={styles.metricsCompact}>
                <Metric label="Présents" value={presentCount} detail="Pointages locaux confirmés" />
                <Metric label="Absents" value={absentCount} detail="Données de démonstration" />
                <Metric label="En attente" value={pendingCount} detail="À simuler" />
              </div>
              <section className={styles.panel}>
                <div className={styles.panelHeader}><div><h2>Registre du jour</h2><p>Les confirmations sont conservées dans le navigateur uniquement.</p></div></div>
                <div className={styles.tableWrap}><table><thead><tr><th>Élève</th><th>Classe</th><th>Statut</th><th>Action locale</th></tr></thead><tbody>
                  {scopedAttendance.map((entry) => {
                    const student = students.find((item) => item.id === entry.studentId);
                    if (!student) return null;
                    return <tr key={entry.id}><td>{student.firstName} {student.lastName}</td><td>{classById.get(student.classId)?.name ?? "—"}</td><td><span className={styles.status + " " + styles[entry.status]}>{entry.status === "present" ? "Présent" : entry.status === "absent" ? "Absent" : "En attente"}</span></td><td>{demo1CanUpdateAttendance(activeRole, entry, assignedCourseIds) && (activeRole !== "teacher" || courses.find((course) => course.id === entry.courseId)?.classId === student.classId) ? <button type="button" className={styles.textButton} onClick={() => updateAttendance(entry, entry.status === "present" ? "pending" : "present")}>{entry.status === "present" ? "Retirer le pointage" : "Marquer présent"}</button> : <span className={styles.helper}>Lecture seule</span>}</td></tr>;
                  })}
                </tbody></table></div>
              </section>
            </>
          )}

          {selectedSection === "cards" && (
            <>
              <SectionTitle eyebrow="IDENTIFICATION ÉTUDIANTE" title="Cartes QR" description="QR imprimables de démonstration. Le contenu encode uniquement un identifiant fictif, pas les données personnelles." action={canPrintQr ? <button type="button" className={styles.primaryButton} onClick={printCards}>Imprimer les cartes</button> : undefined} />
              <div className={styles.cardGrid}>
                {students.map((student) => <article key={student.id} className={styles.printCard}>
                  <div className={styles.printBrand}><span className={styles.brandMarkSmall}>U</span><strong>UNIVIA · DEMO 1</strong></div>
                  <div className={styles.printStudent}>
                    <Image src={student.photo} width={70} height={70} alt={"Portrait fictif de " + student.firstName + " " + student.lastName} />
                    <div><strong>{student.firstName} {student.lastName}</strong><span>{classById.get(student.classId)?.name ?? "Classe"}</span><small>{student.matricule}</small></div>
                  </div>
                  {qrCodes[student.id] ? <Image className={styles.qrCode} src={qrCodes[student.id]} width={112} height={112} alt={"QR de démonstration " + student.matricule} unoptimized /> : <span className={styles.qrPlaceholder}>Génération du QR…</span>}
                  <small className={styles.cardFoot}>Carte fictive · non valide pour le contrôle réel</small>
                </article>)}
              </div>
            </>
          )}

          {selectedSection === "team" && (
            <>
              <SectionTitle eyebrow="UTILISATEURS DE DÉMONSTRATION" title="Équipe & profils" description="Ces profils servent à parcourir les écrans par rôle. Ils ne sont pas des utilisateurs Supabase Auth et ne peuvent pas se connecter." action={canManageTeam ? <button type="button" className={styles.primaryButton} onClick={() => setShowUserForm((current) => !current)}>{showUserForm ? "Fermer" : "Créer un profil"}</button> : undefined} />
              <div className={styles.profileInfo}>
                <strong>{users.length} profils simulés</strong>
                <span>Adresses réservées au domaine fictif <code>demo1.univia.test</code> · aucun mot de passe n’est attribué.</span>
              </div>
              {showUserForm && canManageTeam && <form className={styles.formPanel} onSubmit={addUser}>
                <div className={styles.formHeading}><h2>Nouveau profil simulé</h2><p>Une adresse .test est générée automatiquement. Aucun e-mail n’est envoyé.</p></div>
                <label>Nom complet<input name="name" required maxLength={80} placeholder="Ex. Mariama Camara" /></label>
                <label>Rôle<select name="role" defaultValue="teacher">{demo1AssignableRoles(activeRole).map((role) => <option key={role} value={role}>{DEMO1_ROLE_LABELS[role]}</option>)}</select></label>
                <button type="submit" className={styles.primaryButton}>Créer le profil local</button>
              </form>}
              <section className={styles.panel}>
                <div className={styles.tableWrap}><table><thead><tr><th>Nom</th><th>Adresse fictive</th><th>Rôle</th><th>Connexion</th><th>Action</th></tr></thead><tbody>
                  {users.map((user) => <tr key={user.id}><td><strong>{user.name}</strong></td><td className={styles.mono}>{user.email}</td><td>{DEMO1_ROLE_LABELS[user.role]}</td><td><span className={styles.status + " " + styles.pending}>Profil simulé</span></td><td>{canManageTeam && demo1CanManageProfile(activeRole, user.role) ? <button type="button" className={styles.dangerLink} aria-label={"Retirer le profil " + user.name} onClick={() => removeUser(user)}>Retirer</button> : <span className={styles.helper}>Protégé</span>}</td></tr>)}
                </tbody></table></div>
              </section>
            </>
          )}
          {selectedSection === "finance" && demo1CanReadFinanceSummary(activeRole) && (
            <>
              <SectionTitle
                eyebrow="SITUATION FINANCIÈRE · DONNÉES FICTIVES"
                title="Comptabilité"
                description="Indicateurs de démonstration. Les chiffres et écritures ci-dessous sont fictifs et ne constituent aucun état comptable réel."
              />
              <div className={styles.metricsCompact}>
                <Metric label="Encaissements" value={DEMO1_FINANCE_SUMMARY.collectedGnf.toLocaleString("fr-FR") + " GNF"} detail="Total agrégé fictif" />
                <Metric label="Dépenses" value={DEMO1_FINANCE_SUMMARY.expensesGnf.toLocaleString("fr-FR") + " GNF"} detail="Total agrégé fictif" />
                <Metric label="Solde net" value={DEMO1_FINANCE_SUMMARY.netGnf.toLocaleString("fr-FR") + " GNF"} detail="Encaissements moins dépenses" />
              </div>
              {demo1CanReadFinanceDetails(activeRole) ? (
                <>
                  <section className={styles.panel}>
                    <div className={styles.panelHeader}><div><h2>Règlements individuels</h2><p>Visible uniquement par le rôle Comptabilité.</p></div></div>
                    <div className={styles.tableWrap}>
                      <table>
                        <thead><tr><th>Élève</th><th>Matricule fictif</th><th>Motif</th><th>Montant</th><th>Date</th><th>Statut</th></tr></thead>
                        <tbody>
                          {DEMO1_FINANCE_PAYMENTS.map((payment) => (
                            <tr key={payment.id}>
                              <td><strong>{payment.studentName}</strong></td>
                              <td className={styles.mono}>{payment.matricule}</td>
                              <td>{payment.label}</td>
                              <td>{payment.amountGnf.toLocaleString("fr-FR")} GNF</td>
                              <td>{payment.date}</td>
                              <td><span className={styles.status + " " + styles.present}>{payment.status}</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                  <section className={styles.panel}>
                    <div className={styles.panelHeader}><div><h2>Dépenses de démonstration</h2><p>Détails comptables réservés à ce rôle.</p></div></div>
                    <div className={styles.tableWrap}>
                      <table>
                        <thead><tr><th>Libellé</th><th>Référence fictive</th><th>Montant</th><th>Date</th></tr></thead>
                        <tbody>
                          {DEMO1_FINANCE_EXPENSES.map((expense) => (
                            <tr key={expense.id}>
                              <td><strong>{expense.label}</strong></td>
                              <td className={styles.mono}>{expense.reference}</td>
                              <td>{expense.amountGnf.toLocaleString("fr-FR")} GNF</td>
                              <td>{expense.date}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </>
              ) : (
                <section className={styles.panel}>
                  <div className={styles.panelHeader}><div><h2>Vue financière agrégée</h2><p>Données de pilotage réservées à la Direction et à l’Administration.</p></div></div>
                  <p className={styles.helper}>Les règlements individuels, les matricules et les dépenses détaillées ne sont pas exposés à ce rôle. Ils restent réservés à Comptabilité.</p>
                </section>
              )}
              <Demo1FinanceParity role={activeRole} state={parityState} handlers={parityHandlers} />
              <p className={styles.helper}>Simulation locale : aucun paiement, remboursement, export ou mouvement de caisse n’est réellement enregistré.</p>
            </>
          )}

          {selectedSection === "admissions" && (
            <Demo1AdmissionsSection role={activeRole} state={parityState} handlers={parityHandlers} />
          )}
          {selectedSection === "scolarite" && (
            <Demo1ScolariteSection role={activeRole} state={parityState} handlers={parityHandlers} />
          )}
          {selectedSection === "teaching" && (
            <Demo1TeachingSection
              role={activeRole}
              state={parityState}
              handlers={parityHandlers}
              assignedCourseNames={assignedCourses.map((course) => course.name)}
            />
          )}
          {selectedSection === "student-portal" && <Demo1StudentPortalSection state={parityState} handlers={parityHandlers} />}
          {selectedSection === "reporting" && <Demo1ReportingSection role={activeRole} />}
          {selectedSection === "platform" && <Demo1PlatformSection />}
          {selectedSection === "dormant-modules" && <Demo1DormantModulesSection />}
        </main>
      </div>
    </div>
  );
}
