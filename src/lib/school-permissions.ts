export type SchoolRole = "director" | "admin" | "accountant" | "registrar" | "teacher" | "admissions";
export type SchoolCapability = "school_read" | "academic_read" | "academic_write" | "finance_read" | "finance_write" | "student_finance_read" | "teacher_workspace" | "admissions_read" | "admissions_write";

const ROLE_CAPABILITIES: Record<SchoolRole, readonly SchoolCapability[]> = {
  director: ["school_read", "academic_read", "academic_write", "finance_read", "admissions_read", "admissions_write"],
  admin: ["school_read", "academic_read", "academic_write", "finance_read", "admissions_read", "admissions_write"],
  accountant: ["school_read", "finance_read", "finance_write", "student_finance_read"],
  registrar: ["school_read", "academic_read", "academic_write"],
  teacher: ["school_read", "teacher_workspace"],
  admissions: ["school_read", "admissions_read", "admissions_write"],
};

export function isSchoolRole(role: unknown): role is SchoolRole {
  return typeof role === "string" && Object.prototype.hasOwnProperty.call(ROLE_CAPABILITIES, role);
}

/** Resolve the tenant role only when an active membership selected this school. */
export function resolveTenantRole(
  role: unknown,
  membershipSchoolSlug: string | null,
  requestedSchoolSlug: string
): SchoolRole | null {
  if (!isSchoolRole(role) || !membershipSchoolSlug || membershipSchoolSlug !== requestedSchoolSlug) {
    return null;
  }
  return role;
}

export function roleCanAccess(role: SchoolRole, capability: SchoolCapability): boolean {
  return isSchoolRole(role) && ROLE_CAPABILITIES[role].includes(capability);
}

export function getSchoolCapabilities(role: SchoolRole): readonly SchoolCapability[] {
  return ROLE_CAPABILITIES[role];
}
