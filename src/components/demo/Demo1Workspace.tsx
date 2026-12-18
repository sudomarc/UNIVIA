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
import { ActionMenu } from "@/components/ui/ActionMenu";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { demo1ActionInboxForRole } from "@/lib/demo1-parity";
import styles from "./Demo1Workspace.module.css";

type Section = Demo1Section;
type AcademicTab = "classes" | "courses";
type StudentPhoto = "/students/verifycheck-student-boy.png" | "/students/verifycheck-student-girl.png";

const NAV_GROUPS: Array<{ title: string | null; items: Array<{ id: Section; label: string }> }> = [
  { title: null, items: [{ id: "overview", label: "Aujourd’hui" }] },
  {
    title: "Établissement",
    items: [
      { id: "students", label: "Élèves" },
      { id: "academic", label: "Classes & cours" },
      { id: "attendance", label: "Présences" },
      { id: "cards", label: "Cartes QR" },
    ],
  },
  {
    title: "Gestion",
    items: [
      { id: "admissions", label: "Admissions" },
      { id: "scolarite", label: "Scolarité" },
      { id: "teaching", label: "Mes séances" },
      { id: "student-portal", label: "Portail" },
      { id: "finance", label: "Comptabilité" },
      { id: "team", label: "Équipe" },
    ],
  },
  {
    title: "Pilotage",
    items: [
      { id: "reporting", label: "Indicateurs" },
      { id: "platform", label: "Plateforme" },
      { id: "dormant-modules", label: "Modules" },
    ],
  },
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

function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className={styles.pageHeader}>
      <div>
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {action ? <div className={styles.pageAction}>{action}</div> : null}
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
      setNotice("Décision enregistrée (simulation).");
    },
    onScholarshipDecision: (requestId, decision) => {
      commitParityState((current) => ({
        ...current,
        scholarshipDecisions: { ...current.scholarshipDecisions, [requestId]: decision },
      }));
      setNotice("Décision de bourse enregistrée (simulation).");
    },
    onCandidateDecision: (candidateId, decision) => {
      commitParityState((current) => ({
        ...current,
        candidateDecisions: { ...current.candidateDecisions, [candidateId]: decision },
      }));
      setNotice("Décision d’admission enregistrée (simulation).");
    },
    onGradeEntry: (rowId, score) => {
      commitParityState((current) => ({
        ...current,
        gradeEntries: { ...current.gradeEntries, [rowId]: score },
      }));
      setNotice("Note enregistrée (simulation).");
    },
    onLogbookEntry: (entry) => {
      commitParityState((current) => ({
        ...current,
        sessionLogEntries: [...current.sessionLogEntries, entry],
      }));
      setNotice("Entrée ajoutée (simulation).");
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
  const accessibleSections = NAV_GROUPS.flatMap((group) => group.items).filter((item) => demo1CanAccessSection(activeRole, item.id));
  const selectedSection = accessibleSections.some((item) => item.id === activeSection) ? activeSection : accessibleSections[0]?.id ?? "overview";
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
    setNotice("Rôle : " + DEMO1_ROLE_LABELS[role] + ".");
  }

  function resetWorkspace() {
    if (!demo1CanPerform(activeRole, "workspace_reset")) {
      setNotice("Accès refusé : seul le profil Direction peut réinitialiser tout l’espace.");
      return;
    }
    commitDemoState(() => DEMO1_INITIAL_STATE);
    commitParityState(() => DEMO1_PARITY_INITIAL_STATE);
    setStudentSearch("");
    setNotice("Démo réinitialisée.");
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
    setNotice(firstName + " " + lastName + " ajouté.");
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
    setNotice(student.firstName + " " + student.lastName + " retiré.");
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
    setNotice("Classe " + name + " ajoutée.");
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
    setNotice("Cours " + name + " ajouté.");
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
    setNotice(name + " ajouté.");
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
    setNotice(user.name + " retiré.");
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
    setNotice("Présence mise à jour pour " + (student ? student.firstName + " " + student.lastName : "l’élève") + ".");
  }

  function printCards() {
    if (!demo1CanPerform(activeRole, "qr_print")) {
      setNotice("Accès refusé : ce rôle ne peut pas imprimer les cartes QR.");
      return;
    }
    window.print();
  }

  const pendingActions = demo1ActionInboxForRole(activeRole, parityState).length;
  const todayLabel = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(new Date(DEMO1_DATE + "T12:00:00"));
  const attendanceGroups = [
    { title: "À pointer", entries: scopedAttendance.filter((entry) => entry.status === "pending") },
    { title: "Pointés", entries: scopedAttendance.filter((entry) => entry.status !== "pending") },
  ].filter((group) => group.entries.length > 0);

  function goTo(section: Section) {
    setActiveSection(section);
    setShowStudentForm(false);
    setShowClassForm(false);
    setShowCourseForm(false);
    setShowUserForm(false);
  }

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <Link className={styles.brand} href="/demo/etablissement-1" aria-label="UNIVIA, démo">
          <span className={styles.brandMark}>U</span>
          <span className={styles.brandText}>
            <strong>UNIVIA</strong>
            <small>{DEMO1_SCHOOL_NAME}</small>
          </span>
        </Link>

        <nav className={styles.navigation} aria-label="Navigation de la démo">
          {NAV_GROUPS.map((group) => {
            const items = group.items.filter((item) => demo1CanAccessSection(activeRole, item.id));
            if (items.length === 0) return null;
            return (
              <div key={group.title ?? "principal"} className={styles.navGroup}>
                {group.title ? <p className={styles.navGroupTitle}>{group.title}</p> : null}
                {items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={selectedSection === item.id ? styles.navActive : styles.navItem}
                    aria-current={selectedSection === item.id ? "page" : undefined}
                    onClick={() => goTo(item.id)}
                  >
                    <span>{item.label}</span>
                    {item.id === "overview" && pendingActions > 0 ? (
                      <span className={styles.navBadge} aria-label={pendingActions + " actions en attente"}>{pendingActions}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>

        <div className={styles.sidebarFooter}>
          <label className={styles.roleSwitcher}>
            <span>Rôle</span>
            <select aria-label="Profil simulé" value={activeRole} onChange={(event) => switchRole(event.target.value as Demo1Role)}>
              {Object.entries(DEMO1_ROLE_LABELS).map(([role, label]) => (
                <option key={role} value={role}>{label}</option>
              ))}
            </select>
          </label>
          {canReset ? (
            <button type="button" className={styles.resetButton} onClick={resetWorkspace}>Réinitialiser</button>
          ) : null}
        </div>
      </aside>

      <main className={styles.main}>
        <p className={styles.demoStrip} role="status">
          <span className={styles.demoDot} aria-hidden="true" />
          Environnement fictif — Demo 1 · données locales, aucun compte Auth
          {storageAvailable ? null : " · stockage local indisponible, changements perdus à la fermeture"}
        </p>
        {notice ? <p className={styles.notice} role="status">{notice}</p> : null}
        <div key={selectedSection + "-" + activeRole} className={styles.pageEnter}>

        {selectedSection === "overview" && (
          <>
            <PageHeader title="Aujourd’hui" subtitle={todayLabel} />
            <Demo1ActionInboxSection role={activeRole} state={parityState} handlers={parityHandlers} />
            <div className={styles.metrics}>
              {activeRole === "teacher" ? (
                <>
                  <Metric label="Mes élèves" value={scopedStudents.length} detail="mes classes" />
                  <Metric label="Mes classes" value={scopedClasses.length} detail="affectées" />
                  <Metric label="Mes cours" value={assignedCourses.length} detail="affectés" />
                  <Metric label="Présence" value={attendanceRate + " %"} detail={presentCount + " présents · " + absentCount + " absents"} />
                </>
              ) : activeRole === "registrar" ? (
                <>
                  <Metric label="Élèves" value={students.length} detail="dossiers" />
                  <Metric label="Classes" value={classes.length} detail="groupes" />
                  <Metric label="Cours" value={courses.length} detail="programmés" />
                  <Metric label="À compléter" value={students.filter((student) => student.status === "Dossier à compléter").length} detail="dossiers" />
                </>
              ) : (
                <>
                  <Metric label="Élèves" value={students.length} detail="inscrits" />
                  <Metric label="Classes" value={classes.length} detail="groupes" />
                  <Metric label="Cours" value={courses.length} detail="programmés" />
                  <Metric label="Présence" value={attendanceRate + " %"} detail={presentCount + " présents · " + absentCount + " absents"} />
                </>
              )}
            </div>
            <div className={styles.overviewGrid}>
              <section className={styles.panel}>
                <div className={styles.panelHeader}>
                  <h2>Présences du jour</h2>
                  <button type="button" className={styles.textButton} onClick={() => goTo("attendance")}>Tout voir</button>
                </div>
                <p className={styles.registerSummary}>
                  <span><i className={styles.presentDot} />{presentCount} présents</span>
                  <span><i className={styles.absentDot} />{absentCount} absents</span>
                  <span><i className={styles.pendingDot} />{pendingCount} en attente</span>
                </p>
                <ul className={styles.rows}>
                  {scopedAttendance.slice(0, 6).map((entry) => {
                    const student = students.find((item) => item.id === entry.studentId);
                    return (
                      <li key={entry.id} className={styles.row}>
                        <span className={styles.rowMain}>
                          <strong>{student ? student.firstName + " " + student.lastName : "Élève archivé"}</strong>
                          <small>{student ? classById.get(student.classId)?.name ?? "—" : "—"}</small>
                        </span>
                        <span className={styles.status + " " + styles[entry.status]}>{entry.status === "present" ? "Présent" : entry.status === "absent" ? "Absent" : "En attente"}</span>
                      </li>
                    );
                  })}
                </ul>
              </section>
              <section className={styles.panel}>
                <div className={styles.panelHeader}><h2>En bref</h2></div>
                <ul className={styles.rows}>
                  {activeRole === "teacher" ? (
                    <>
                      <li className={styles.row}><span className={styles.rowMain}><strong>{assignedCourses.length} cours affectés</strong></span></li>
                      <li className={styles.row}><span className={styles.rowMain}><strong>{scopedStudents.length} élèves suivis</strong></span></li>
                      <li className={styles.row}><span className={styles.rowMain}><strong>{scopedAttendance.length} pointages visibles</strong></span></li>
                    </>
                  ) : activeRole === "registrar" ? (
                    <>
                      <li className={styles.row}><span className={styles.rowMain}><strong>{students.length} dossiers</strong></span></li>
                      <li className={styles.row}><span className={styles.rowMain}><strong>{classes.length} classes</strong></span></li>
                      <li className={styles.row}><span className={styles.rowMain}><strong>{courses.length} cours</strong></span></li>
                    </>
                  ) : (
                    <>
                      <li className={styles.row}><span className={styles.rowMain}><strong>{users.length} profils</strong><small>rôles de l’établissement</small></span></li>
                      <li className={styles.row}><span className={styles.rowMain}><strong>{students.length} cartes QR</strong><small>prêtes à imprimer</small></span></li>
                      <li className={styles.row}><span className={styles.rowMain}><strong>{courses.length} cours</strong><small>toutes classes</small></span></li>
                    </>
                  )}
                </ul>
              </section>
            </div>
          </>
        )}

        {selectedSection === "students" && (
          <>
            <PageHeader
              title="Élèves"
              subtitle={students.length + " dossiers"}
              action={canManageStudents ? <Button onClick={() => setShowStudentForm(true)}>Ajouter un élève</Button> : undefined}
            />
            <div className={styles.searchBar}>
              <input aria-label="Rechercher un élève" value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} placeholder="Rechercher un nom, un matricule, une classe…" />
            </div>
            <section className={styles.panel}>
              {visibleStudents.length === 0 ? (
                <EmptyState
                  title="Aucun élève trouvé"
                  description="Essaie un autre nom ou efface la recherche."
                  action={<Button variant="secondary" size="sm" onClick={() => setStudentSearch("")}>Effacer la recherche</Button>}
                />
              ) : (
                <div className={styles.tableWrap}>
                  <table>
                    <thead><tr><th>Élève</th><th>Matricule</th><th>Classe</th><th>Dossier</th><th><span className={styles.srOnly}>Actions</span></th></tr></thead>
                    <tbody>
                      {visibleStudents.map((student) => (
                        <tr key={student.id}>
                          <td><span className={styles.studentCell}><Image src={student.photo} width={36} height={36} alt={"Portrait fictif de " + student.firstName + " " + student.lastName} /> <strong>{student.firstName} {student.lastName}</strong></span></td>
                          <td className={styles.mono}>{student.matricule}</td>
                          <td>{classById.get(student.classId)?.name ?? "Classe retirée"}</td>
                          <td><span className={styles.status + " " + (student.status === "Inscrit" ? styles.present : styles.pending)}>{student.status}</span></td>
                          <td className={styles.cellAction}>
                            {canManageStudents ? (
                              <ActionMenu
                                label={"Plus d'actions pour " + student.firstName + " " + student.lastName}
                                items={[{ label: "Retirer l’élève", danger: true, onSelect: () => archiveStudent(student) }]}
                              />
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            <Modal isOpen={showStudentForm && canManageStudents} onClose={() => setShowStudentForm(false)} title="Nouvel élève" size="sm">
              <form className={styles.form} onSubmit={addStudent}>
                <label>Prénom<input name="firstName" required maxLength={60} placeholder="Ex. Mariama" autoFocus /></label>
                <label>Nom<input name="lastName" required maxLength={60} placeholder="Ex. Camara" /></label>
                <label>Classe<select name="classId" required defaultValue={classes[0]?.id ?? ""}>{classes.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}</select></label>
                <label>Portrait<select name="photo" defaultValue="/students/verifycheck-student-girl.png"><option value="/students/verifycheck-student-girl.png">Portrait fictif — A</option><option value="/students/verifycheck-student-boy.png">Portrait fictif — B</option></select></label>
                <Button type="submit" fullWidth>Créer le dossier local</Button>
              </form>
            </Modal>
          </>
        )}

        {selectedSection === "academic" && (
          <>
            <PageHeader
              title="Classes & cours"
              subtitle={scopedClasses.length + " classes · " + assignedCourses.length + " cours"}
              action={canManageAcademics ? (
                academicTab === "classes"
                  ? <Button onClick={() => setShowClassForm(true)}>Ajouter une classe</Button>
                  : <Button onClick={() => setShowCourseForm(true)}>Ajouter un cours</Button>
              ) : undefined}
            />
            <div className={styles.tabs} role="tablist" aria-label="Classes ou cours">
              <button type="button" role="tab" aria-selected={academicTab === "classes"} className={academicTab === "classes" ? styles.tabActive : ""} onClick={() => setAcademicTab("classes")}>Classes</button>
              <button type="button" role="tab" aria-selected={academicTab === "courses"} className={academicTab === "courses" ? styles.tabActive : ""} onClick={() => setAcademicTab("courses")}>Cours</button>
            </div>
            {academicTab === "classes" ? (
              scopedClasses.length === 0 ? (
                <section className={styles.panel}><EmptyState title="Aucune classe" description="Les classes de ce rôle apparaîtront ici." /></section>
              ) : (
                <div className={styles.classGrid}>
                  {scopedClasses.map((schoolClass) => (
                    <article key={schoolClass.id} className={styles.classCard}>
                      <span>{schoolClass.program}</span>
                      <h3>{schoolClass.name}</h3>
                      <p>{schoolClass.level}</p>
                      <div><strong>{studentsByClass[schoolClass.id] ?? 0}</strong><small> / {schoolClass.capacity} élèves</small></div>
                      <small>{assignedCourses.filter((course) => course.classId === schoolClass.id).length} cours</small>
                    </article>
                  ))}
                </div>
              )
            ) : (
              <section className={styles.panel}>
                {assignedCourses.length === 0 ? (
                  <EmptyState title="Aucun cours" description="Les cours de ce rôle apparaîtront ici." />
                ) : (
                  <ul className={styles.rows}>
                    {assignedCourses.map((course) => (
                      <li key={course.id} className={styles.row}>
                        <span className={styles.rowMain}>
                          <strong>{course.name}</strong>
                          <small>{classById.get(course.classId)?.name ?? "Classe retirée"} · {course.teacher} · {course.room}</small>
                        </span>
                        <span className={styles.rowMeta}>{course.day} · {course.start}–{course.end}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            <Modal isOpen={showClassForm && canManageAcademics} onClose={() => setShowClassForm(false)} title="Nouvelle classe" size="sm">
              <form className={styles.form} onSubmit={addClass}>
                <label>Nom<input name="name" required maxLength={80} placeholder="Licence 1 Informatique" autoFocus /></label>
                <label>Niveau<input name="level" required maxLength={40} placeholder="Licence 1" /></label>
                <label>Formation<input name="program" required maxLength={60} placeholder="Informatique" /></label>
                <label>Capacité<input name="capacity" type="number" min="1" max="500" defaultValue="35" required /></label>
                <Button type="submit" fullWidth>Ajouter la classe</Button>
              </form>
            </Modal>
            <Modal isOpen={showCourseForm && canManageAcademics} onClose={() => setShowCourseForm(false)} title="Nouveau cours" size="sm">
              <form className={styles.form} onSubmit={addCourse}>
                <label>Intitulé<input name="name" required maxLength={100} placeholder="Méthodologie universitaire" autoFocus /></label>
                <label>Classe<select name="classId" defaultValue={classes[0]?.id ?? ""}>{classes.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}</select></label>
                <label>Enseignant<input name="teacher" required maxLength={80} placeholder="Prénom Nom" /></label>
                <label>Salle<input name="room" maxLength={30} placeholder="A-204" /></label>
                <label>Jour<select name="day" defaultValue="Lundi">{["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"].map((day) => <option key={day}>{day}</option>)}</select></label>
                <div className={styles.formRow}>
                  <label>Début<input name="start" type="time" required defaultValue="08:00" /></label>
                  <label>Fin<input name="end" type="time" required defaultValue="10:00" /></label>
                </div>
                <Button type="submit" fullWidth>Ajouter le cours</Button>
              </form>
            </Modal>
          </>
        )}

        {selectedSection === "attendance" && (
          <>
            <PageHeader title="Présences" subtitle={todayLabel} />
            <p className={styles.registerSummary}>
              <span><i className={styles.presentDot} />{presentCount} présents</span>
              <span><i className={styles.absentDot} />{absentCount} absents</span>
              <span><i className={styles.pendingDot} />{pendingCount} en attente</span>
            </p>
            {attendanceGroups.length === 0 ? (
              <section className={styles.panel}><EmptyState title="Rien à pointer" description="Aucun pointage pour ce rôle aujourd’hui." /></section>
            ) : attendanceGroups.map((group) => (
              <section key={group.title} className={styles.panel}>
                <div className={styles.panelHeader}><h2>{group.title}</h2><span className={styles.panelCount}>{group.entries.length}</span></div>
                <div className={styles.tableWrap}>
                  <table>
                    <thead><tr><th>Élève</th><th>Classe</th><th>Statut</th><th><span className={styles.srOnly}>Action</span></th></tr></thead>
                    <tbody>
                      {group.entries.map((entry) => {
                        const student = students.find((item) => item.id === entry.studentId);
                        if (!student) return null;
                        const canUpdate = demo1CanUpdateAttendance(activeRole, entry, assignedCourseIds) && (activeRole !== "teacher" || courses.find((course) => course.id === entry.courseId)?.classId === student.classId);
                        return (
                          <tr key={entry.id}>
                            <td><strong>{student.firstName} {student.lastName}</strong></td>
                            <td>{classById.get(student.classId)?.name ?? "—"}</td>
                            <td><span className={styles.status + " " + styles[entry.status]}>{entry.status === "present" ? "Présent" : entry.status === "absent" ? "Absent" : "En attente"}</span></td>
                            <td className={styles.cellAction}>
                              {canUpdate ? (
                                entry.status === "present" ? (
                                  <ActionMenu label={"Plus d'actions pour " + student.firstName + " " + student.lastName} items={[{ label: "Retirer le pointage", onSelect: () => updateAttendance(entry, "pending") }]} />
                                ) : (
                                  <Button size="sm" variant="secondary" onClick={() => updateAttendance(entry, "present")}>Marquer présent</Button>
                                )
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </>
        )}

        {selectedSection === "cards" && (
          <>
            <PageHeader
              title="Cartes QR"
              subtitle={students.length + " cartes"}
              action={canPrintQr ? <Button onClick={printCards}>Imprimer</Button> : undefined}
            />
            <div className={styles.cardGrid}>
              {students.map((student) => (
                <article key={student.id} className={styles.printCard}>
                  <div className={styles.printBrand}><span className={styles.brandMarkSmall}>U</span><strong>UNIVIA · DEMO 1</strong></div>
                  <div className={styles.printStudent}>
                    <Image src={student.photo} width={70} height={70} alt={"Portrait fictif de " + student.firstName + " " + student.lastName} />
                    <div><strong>{student.firstName} {student.lastName}</strong><span>{classById.get(student.classId)?.name ?? "Classe"}</span><small>{student.matricule}</small></div>
                  </div>
                  {qrCodes[student.id] ? <Image className={styles.qrCode} src={qrCodes[student.id]} width={112} height={112} alt={"QR de démonstration " + student.matricule} unoptimized /> : <span className={styles.qrPlaceholder}>Génération du QR…</span>}
                  <small className={styles.cardFoot}>Carte fictive · non valide pour le contrôle réel</small>
                </article>
              ))}
            </div>
          </>
        )}

        {selectedSection === "team" && (
          <>
            <PageHeader
              title="Équipe"
              subtitle={users.length + " profils · aucun mot de passe n’est attribué"}
              action={canManageTeam ? <Button onClick={() => setShowUserForm(true)}>Créer un profil</Button> : undefined}
            />
            <section className={styles.panel}>
              <div className={styles.tableWrap}>
                <table>
                  <thead><tr><th>Nom</th><th>Adresse</th><th>Rôle</th><th><span className={styles.srOnly}>Actions</span></th></tr></thead>
                  <tbody>
                    {users.map((user) => (
                      <tr key={user.id}>
                        <td><strong>{user.name}</strong></td>
                        <td className={styles.mono}>{user.email}</td>
                        <td>{DEMO1_ROLE_LABELS[user.role]}</td>
                        <td className={styles.cellAction}>
                          {canManageTeam && demo1CanManageProfile(activeRole, user.role) ? (
                            <ActionMenu label={"Plus d'actions pour " + user.name} items={[{ label: "Retirer le profil", danger: true, onSelect: () => removeUser(user) }]} />
                          ) : (
                            <span className={styles.helper}>Protégé</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <Modal isOpen={showUserForm && canManageTeam} onClose={() => setShowUserForm(false)} title="Nouveau profil" size="sm">
              <form className={styles.form} onSubmit={addUser}>
                <label>Nom complet<input name="name" required maxLength={80} placeholder="Ex. Mariama Camara" autoFocus /></label>
                <label>Rôle<select name="role" defaultValue="teacher">{demo1AssignableRoles(activeRole).map((role) => <option key={role} value={role}>{DEMO1_ROLE_LABELS[role]}</option>)}</select></label>
                <Button type="submit" fullWidth>Créer le profil local</Button>
              </form>
            </Modal>
          </>
        )}

        {selectedSection === "finance" && demo1CanReadFinanceSummary(activeRole) && (
          <>
            <PageHeader title="Comptabilité" subtitle="Données fictives" />
            <div className={styles.metricsCompact}>
              <Metric label="Encaissements" value={DEMO1_FINANCE_SUMMARY.collectedGnf.toLocaleString("fr-FR") + " GNF"} detail="total" />
              <Metric label="Dépenses" value={DEMO1_FINANCE_SUMMARY.expensesGnf.toLocaleString("fr-FR") + " GNF"} detail="total" />
              <Metric label="Solde net" value={DEMO1_FINANCE_SUMMARY.netGnf.toLocaleString("fr-FR") + " GNF"} detail="encaissements − dépenses" />
            </div>
            {demo1CanReadFinanceDetails(activeRole) ? (
              <>
                <section className={styles.panel}>
                  <div className={styles.panelHeader}><h2>Règlements individuels</h2></div>
                  <div className={styles.tableWrap}>
                    <table>
                      <thead><tr><th>Élève</th><th>Matricule</th><th>Motif</th><th>Montant</th><th>Date</th><th>Statut</th></tr></thead>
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
                  <div className={styles.panelHeader}><h2>Dépenses</h2></div>
                  <ul className={styles.rows}>
                    {DEMO1_FINANCE_EXPENSES.map((expense) => (
                      <li key={expense.id} className={styles.row}>
                        <span className={styles.rowMain}><strong>{expense.label}</strong><small>{expense.reference} · {expense.date}</small></span>
                        <span className={styles.rowMeta}>{expense.amountGnf.toLocaleString("fr-FR")} GNF</span>
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            ) : (
              <section className={styles.panel}>
                <EmptyState title="Vue d’ensemble uniquement" description="Le détail des règlements est réservé à la Comptabilité." />
              </section>
            )}
            <Demo1FinanceParity role={activeRole} state={parityState} handlers={parityHandlers} />
          </>
        )}

        {selectedSection === "admissions" && <Demo1AdmissionsSection role={activeRole} state={parityState} handlers={parityHandlers} />}
        {selectedSection === "scolarite" && <Demo1ScolariteSection role={activeRole} state={parityState} handlers={parityHandlers} />}
        {selectedSection === "teaching" && (
          <Demo1TeachingSection role={activeRole} state={parityState} handlers={parityHandlers} assignedCourseNames={assignedCourses.map((course) => course.name)} />
        )}
        {selectedSection === "student-portal" && <Demo1StudentPortalSection state={parityState} handlers={parityHandlers} />}
        {selectedSection === "reporting" && <Demo1ReportingSection role={activeRole} />}
        {selectedSection === "platform" && <Demo1PlatformSection />}
        {selectedSection === "dormant-modules" && <Demo1DormantModulesSection />}
        </div>
      </main>
    </div>
  );
}
