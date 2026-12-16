export type Demo1Role = "director" | "admin" | "registrar" | "accountant" | "teacher";

export type Demo1SchoolClass = {
  id: string;
  name: string;
  level: string;
  program: string;
  capacity: number;
};

export type Demo1Student = {
  id: string;
  matricule: string;
  firstName: string;
  lastName: string;
  classId: string;
  status: "Inscrit" | "Dossier à compléter";
  photo: string;
  createdAt: string;
};

export type Demo1Course = {
  id: string;
  name: string;
  classId: string;
  teacher: string;
  room: string;
  day: string;
  start: string;
  end: string;
};

export type Demo1User = {
  id: string;
  name: string;
  email: string;
  role: Demo1Role;
  status: "Actif" | "Suspendu";
};

export type Demo1Attendance = {
  id: string;
  studentId: string;
  courseId: string;
  date: string;
  status: "present" | "absent" | "pending";
  source: "qr" | "manual";
};

export type Demo1State = {
  students: Demo1Student[];
  classes: Demo1SchoolClass[];
  courses: Demo1Course[];
  users: Demo1User[];
  attendance: Demo1Attendance[];
};

export const DEMO1_STORAGE_KEY = "univia-demo1-workspace-v2";
export const DEMO1_DATE = "2026-12-16";
export const DEMO1_NAME = "Demo 1";
export const DEMO1_SCHOOL_NAME = "Établissement de démonstration — Demo 1";

export const DEMO1_ROLE_LABELS: Record<Demo1Role, string> = {
  director: "Direction",
  admin: "Administrateur",
  registrar: "Responsable scolarité",
  accountant: "Comptabilité",
  teacher: "Enseignant",
};

export const DEMO1_INITIAL_CLASSES: Demo1SchoolClass[] = [
  { id: "demo1-class-l1-gestion", name: "Licence 1 Gestion", level: "Licence 1", program: "Gestion", capacity: 40 },
  { id: "demo1-class-l2-gestion", name: "Licence 2 Gestion", level: "Licence 2", program: "Gestion", capacity: 40 },
  { id: "demo1-class-l1-droit", name: "Licence 1 Droit", level: "Licence 1", program: "Droit", capacity: 36 },
  { id: "demo1-class-m1-finance", name: "Master 1 Finance", level: "Master 1", program: "Finance", capacity: 30 },
];

export const DEMO1_INITIAL_COURSES: Demo1Course[] = [
  { id: "demo1-course-compta-1", name: "Comptabilité générale", classId: "demo1-class-l1-gestion", teacher: "Aminata Bah", room: "A-201", day: "Lundi", start: "08:00", end: "10:00" },
  { id: "demo1-course-economie-1", name: "Introduction à l’économie", classId: "demo1-class-l1-gestion", teacher: "Aminata Bah", room: "A-202", day: "Mardi", start: "10:00", end: "12:00" },
  { id: "demo1-course-marketing-2", name: "Marketing fondamental", classId: "demo1-class-l2-gestion", teacher: "Ibrahima Diallo", room: "B-104", day: "Lundi", start: "09:00", end: "11:00" },
  { id: "demo1-course-stat-2", name: "Statistiques appliquées", classId: "demo1-class-l2-gestion", teacher: "Mariam Camara", room: "B-105", day: "Mercredi", start: "08:00", end: "10:00" },
  { id: "demo1-course-droit-1", name: "Introduction au droit", classId: "demo1-class-l1-droit", teacher: "Fatoumata Barry", room: "A-105", day: "Lundi", start: "10:00", end: "12:00" },
  { id: "demo1-course-constitution", name: "Droit constitutionnel", classId: "demo1-class-l1-droit", teacher: "Mamadou Bah", room: "A-106", day: "Jeudi", start: "13:00", end: "15:00" },
  { id: "demo1-course-analyse", name: "Analyse financière", classId: "demo1-class-m1-finance", teacher: "Aminata Diallo", room: "C-302", day: "Lundi", start: "13:00", end: "15:00" },
  { id: "demo1-course-audit", name: "Audit et contrôle", classId: "demo1-class-m1-finance", teacher: "Sékou Camara", room: "C-303", day: "Vendredi", start: "08:00", end: "10:00" },
];

const fakeStudents: Array<Omit<Demo1Student, "createdAt">> = [
  { id: "demo1-student-001", matricule: "D1-26-001", firstName: "Mamadou", lastName: "Diallo", classId: "demo1-class-l1-gestion", status: "Inscrit", photo: "/students/verifycheck-student-boy.png" },
  { id: "demo1-student-002", matricule: "D1-26-002", firstName: "Aïssatou", lastName: "Bah", classId: "demo1-class-l2-gestion", status: "Inscrit", photo: "/students/verifycheck-student-girl.png" },
  { id: "demo1-student-003", matricule: "D1-26-003", firstName: "Ibrahima", lastName: "Camara", classId: "demo1-class-l1-gestion", status: "Dossier à compléter", photo: "/students/verifycheck-student-boy.png" },
  { id: "demo1-student-004", matricule: "D1-26-004", firstName: "Fatoumata", lastName: "Barry", classId: "demo1-class-l1-droit", status: "Inscrit", photo: "/students/verifycheck-student-girl.png" },
  { id: "demo1-student-005", matricule: "D1-26-005", firstName: "Alpha", lastName: "Condé", classId: "demo1-class-m1-finance", status: "Inscrit", photo: "/students/verifycheck-student-boy.png" },
  { id: "demo1-student-006", matricule: "D1-26-006", firstName: "Mariama", lastName: "Sow", classId: "demo1-class-l2-gestion", status: "Inscrit", photo: "/students/verifycheck-student-girl.png" },
  { id: "demo1-student-007", matricule: "D1-26-007", firstName: "Ousmane", lastName: "Barry", classId: "demo1-class-l1-droit", status: "Inscrit", photo: "/students/verifycheck-student-boy.png" },
  { id: "demo1-student-008", matricule: "D1-26-008", firstName: "Kadiatou", lastName: "Camara", classId: "demo1-class-l1-gestion", status: "Inscrit", photo: "/students/verifycheck-student-girl.png" },
  { id: "demo1-student-009", matricule: "D1-26-009", firstName: "Mohamed", lastName: "Keita", classId: "demo1-class-l2-gestion", status: "Inscrit", photo: "/students/verifycheck-student-boy.png" },
  { id: "demo1-student-010", matricule: "D1-26-010", firstName: "Hawa", lastName: "Sylla", classId: "demo1-class-m1-finance", status: "Inscrit", photo: "/students/verifycheck-student-girl.png" },
  { id: "demo1-student-011", matricule: "D1-26-011", firstName: "Boubacar", lastName: "Barry", classId: "demo1-class-l1-droit", status: "Dossier à compléter", photo: "/students/verifycheck-student-boy.png" },
  { id: "demo1-student-012", matricule: "D1-26-012", firstName: "Nènè", lastName: "Camara", classId: "demo1-class-l1-gestion", status: "Inscrit", photo: "/students/verifycheck-student-girl.png" },
];

export const DEMO1_INITIAL_STUDENTS: Demo1Student[] = fakeStudents.map((student) => ({
  ...student,
  createdAt: DEMO1_DATE,
}));

export const DEMO1_INITIAL_USERS: Demo1User[] = [
  { id: "demo1-user-director", name: "Aminata Diallo", email: "direction@demo1.univia.test", role: "director", status: "Actif" },
  { id: "demo1-user-admin", name: "Mamadou Camara", email: "admin@demo1.univia.test", role: "admin", status: "Actif" },
  { id: "demo1-user-registrar", name: "Fatoumata Bah", email: "scolarite@demo1.univia.test", role: "registrar", status: "Actif" },
  { id: "demo1-user-accountant", name: "Ibrahima Barry", email: "comptabilite@demo1.univia.test", role: "accountant", status: "Actif" },
  { id: "demo1-user-teacher", name: "Aminata Bah", email: "enseignant@demo1.univia.test", role: "teacher", status: "Actif" },
];

export const DEMO1_INITIAL_ATTENDANCE: Demo1Attendance[] = DEMO1_INITIAL_STUDENTS.map((student, index) => ({
  id: "demo1-attendance-" + student.id,
  studentId: student.id,
  courseId:
    DEMO1_INITIAL_COURSES.find((course) => course.classId === student.classId)?.id ??
    DEMO1_INITIAL_COURSES[0].id,
  date: DEMO1_DATE,
  status: index < 9 ? "present" : index < 11 ? "absent" : "pending",
  source: index < 9 ? "qr" : "manual",
}));

export const DEMO1_INITIAL_STATE: Demo1State = {
  students: DEMO1_INITIAL_STUDENTS,
  classes: DEMO1_INITIAL_CLASSES,
  courses: DEMO1_INITIAL_COURSES,
  users: DEMO1_INITIAL_USERS,
  attendance: DEMO1_INITIAL_ATTENDANCE,
};

export type Demo1FinancePayment = {
  id: string;
  studentId: string;
  studentName: string;
  matricule: string;
  label: string;
  amountGnf: number;
  date: string;
  status: "Réglé" | "Partiel";
};

export type Demo1FinanceExpense = {
  id: string;
  label: string;
  reference: string;
  amountGnf: number;
  date: string;
};

export const DEMO1_FINANCE_SUMMARY = {
  currency: "GNF",
  collectedGnf: 6_200_000,
  expensesGnf: 1_450_000,
  netGnf: 4_750_000,
};

export const DEMO1_FINANCE_PAYMENTS: Demo1FinancePayment[] = [
  { id: "demo1-payment-001", studentId: "demo1-student-001", studentName: "Mamadou Diallo", matricule: "D1-26-001", label: "Frais de scolarité — tranche 1", amountGnf: 750_000, date: "2026-12-02", status: "Réglé" },
  { id: "demo1-payment-002", studentId: "demo1-student-002", studentName: "Aïssatou Bah", matricule: "D1-26-002", label: "Frais de scolarité — tranche 1", amountGnf: 1_200_000, date: "2026-12-04", status: "Réglé" },
  { id: "demo1-payment-003", studentId: "demo1-student-003", studentName: "Ibrahima Camara", matricule: "D1-26-003", label: "Inscription et scolarité", amountGnf: 2_000_000, date: "2026-12-08", status: "Réglé" },
  { id: "demo1-payment-004", studentId: "demo1-student-004", studentName: "Fatoumata Barry", matricule: "D1-26-004", label: "Frais annuels", amountGnf: 2_250_000, date: "2026-12-10", status: "Réglé" },
];

export const DEMO1_FINANCE_EXPENSES: Demo1FinanceExpense[] = [
  { id: "demo1-expense-001", label: "Fournitures pédagogiques", reference: "DEMO-DEP-001", amountGnf: 750_000, date: "2026-12-03" },
  { id: "demo1-expense-002", label: "Maintenance des équipements", reference: "DEMO-DEP-002", amountGnf: 700_000, date: "2026-12-09" },
];
