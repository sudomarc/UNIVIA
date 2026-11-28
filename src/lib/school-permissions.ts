export type SchoolRole = "director" | "admin" | "accountant" | "registrar" | "teacher" | "dev";
export type SchoolCapability = "platform" | "school_read" | "academic_write" | "finance_read" | "finance_write" | "teacher_workspace";

const ROLE_CAPABILITIES: Record<SchoolRole, readonly SchoolCapability[]> = {
  dev: ["platform", "school_read", "academic_write", "finance_read", "finance_write", "teacher_workspace"],
  director: ["school_read", "academic_write", "finance_read", "finance_write"],
  admin: ["school_read", "academic_write", "finance_read", "finance_write"],
  accountant: ["school_read", "finance_read", "finance_write"],
  registrar: ["school_read", "academic_write"],
  teacher: ["school_read", "teacher_workspace"],
};

export function roleCanAccess(role: SchoolRole, capability: SchoolCapability): boolean {
  return ROLE_CAPABILITIES[role].includes(capability);
}
