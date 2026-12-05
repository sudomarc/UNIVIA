/**
 * Test helper for school-entitlements-guard.
 * This is a copy of the capabilityToModule function to avoid path alias issues in tests.
 */

export type SchoolCapability =
  | "school_read"
  | "academic_read"
  | "academic_write"
  | "finance_read"
  | "finance_write"
  | "student_finance_read"
  | "teacher_workspace"
  | "admissions_read"
  | "admissions_write";

export type ModuleCode = "core" | "academic" | "finance" | "admin" | "communication" | "admissions";

/**
 * Maps a SchoolCapability to the required ModuleCode for entitlements check.
 * Core capabilities (school_read) don't require a specific module.
 */
export function capabilityToModule(capability: SchoolCapability): ModuleCode | null {
  switch (capability) {
    case "academic_read":
    case "academic_write":
      return "academic";
    case "finance_read":
    case "finance_write":
    case "student_finance_read":
      return "finance";
    case "admissions_read":
    case "admissions_write":
      return "admissions";
    case "teacher_workspace":
      return "academic"; // Teachers need academic module for their workspace
    case "school_read":
      return null; // Core capability, always available with active membership
    default:
      return null;
  }
}