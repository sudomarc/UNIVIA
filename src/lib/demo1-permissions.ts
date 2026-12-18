import type { Demo1Attendance, Demo1Course, Demo1Role } from "./demo1-fixtures";

export type Demo1Section =
  | "overview"
  | "students"
  | "academic"
  | "attendance"
  | "cards"
  | "team"
  | "finance"
  | "admissions"
  | "scolarite"
  | "teaching"
  | "student-portal"
  | "reporting"
  | "platform"
  | "dormant-modules";

export type Demo1Action =
  | "student_create"
  | "student_archive"
  | "academic_manage"
  | "attendance_manage"
  | "team_manage"
  | "workspace_reset"
  | "qr_print"
  | "payment_validate"
  | "scholarship_decide"
  | "candidate_decide"
  | "grade_enter"
  | "logbook_write";

export const DEMO1_SECTIONS_BY_ROLE: Record<Demo1Role, readonly Demo1Section[]> = {
  director: [
    "overview", "students", "academic", "attendance", "cards", "team", "finance",
    "admissions", "scolarite", "student-portal", "reporting", "platform", "dormant-modules",
  ],
  admin: [
    "overview", "students", "academic", "attendance", "cards", "team", "finance",
    "admissions", "scolarite", "student-portal", "reporting", "dormant-modules",
  ],
  registrar: [
    "overview", "students", "academic", "attendance", "cards",
    "admissions", "scolarite", "student-portal",
  ],
  accountant: ["finance", "reporting"],
  teacher: ["overview", "academic", "attendance", "teaching", "student-portal"],
};

const ROLE_ACTIONS: Record<Demo1Role, readonly Demo1Action[]> = {
  director: [
    "student_create",
    "student_archive",
    "academic_manage",
    "attendance_manage",
    "team_manage",
    "workspace_reset",
    "qr_print",
    "scholarship_decide",
    "candidate_decide",
  ],
  admin: [
    "student_create",
    "student_archive",
    "academic_manage",
    "attendance_manage",
    "team_manage",
    "qr_print",
  ],
  registrar: [
    "student_create",
    "student_archive",
    "academic_manage",
    "attendance_manage",
    "qr_print",
    "candidate_decide",
    "grade_enter",
  ],
  accountant: ["payment_validate"],
  teacher: ["grade_enter", "logbook_write"],
};

const ASSIGNABLE_ROLES: Record<"director" | "admin", readonly Demo1Role[]> = {
  director: ["admin", "accountant", "registrar", "teacher"],
  admin: ["accountant", "registrar", "teacher"],
};

export function demo1CanAccessSection(role: Demo1Role, section: Demo1Section): boolean {
  return DEMO1_SECTIONS_BY_ROLE[role].includes(section);
}

export function demo1CanPerform(role: Demo1Role, action: Demo1Action): boolean {
  return ROLE_ACTIONS[role].includes(action);
}

/** Keep school-role assignment identical to the live membership policy. */
export function demo1AssignableRoles(actorRole: Demo1Role): Demo1Role[] {
  return actorRole === "director" || actorRole === "admin"
    ? [...ASSIGNABLE_ROLES[actorRole]]
    : [];
}

/** The actor may remove only profiles whose role they are allowed to assign. */
export function demo1CanManageProfile(actorRole: Demo1Role, targetRole: Demo1Role): boolean {
  return demo1AssignableRoles(actorRole).includes(targetRole);
}

export function demo1CanReadFinanceSummary(role: Demo1Role): boolean {
  return role === "director" || role === "admin" || role === "accountant";
}

/** Individual student balances and payment details are reserved for Accounting. */
export function demo1CanReadFinanceDetails(role: Demo1Role): boolean {
  return role === "accountant";
}

function normalizeTeacherName(value: string): string {
  return value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr");
}

/** Teachers see only courses explicitly assigned to their simulated profile. */
export function demo1AssignedCourses(
  teacherName: string,
  courses: readonly Demo1Course[],
): Demo1Course[] {
  const normalizedName = normalizeTeacherName(teacherName);
  if (!normalizedName) return [];
  return courses.filter((course) => normalizeTeacherName(course.teacher) === normalizedName);
}

/** A teacher may change attendance only for one of their assigned courses. */
export function demo1CanUpdateAttendance(
  role: Demo1Role,
  attendance: Pick<Demo1Attendance, "courseId">,
  assignedCourseIds: readonly string[] = [],
): boolean {
  if (role === "teacher") {
    return Boolean(attendance.courseId) && assignedCourseIds.includes(attendance.courseId);
  }
  return demo1CanPerform(role, "attendance_manage");
}

/** Accounting validates declared payments; leadership only sees aggregates. */
export function demo1CanValidatePayment(role: Demo1Role): boolean {
  return demo1CanPerform(role, "payment_validate");
}

/** Scholarships, reductions and exemptions are decided by Direction only. */
export function demo1CanDecideScholarship(role: Demo1Role): boolean {
  return demo1CanPerform(role, "scholarship_decide");
}

/** The platform preview is an operator demonstration, shown to Direction only. */
export function demo1CanViewPlatformPreview(role: Demo1Role): boolean {
  return demo1CanAccessSection(role, "platform");
}
