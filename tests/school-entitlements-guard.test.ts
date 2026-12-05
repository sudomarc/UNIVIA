import test from "node:test";
import assert from "node:assert/strict";
import { capabilityToModule } from "./helpers/school-entitlements-guard-helper.ts";

type SchoolCapability = "school_read" | "academic_read" | "academic_write" | "finance_read" | "finance_write" | "student_finance_read" | "teacher_workspace" | "admissions_read" | "admissions_write";

test("school-entitlements-guard: capabilityToModule", () => {
  // Academic capabilities
  assert.equal(capabilityToModule("academic_read" as SchoolCapability), "academic");
  assert.equal(capabilityToModule("academic_write" as SchoolCapability), "academic");

  // Finance capabilities
  assert.equal(capabilityToModule("finance_read" as SchoolCapability), "finance");
  assert.equal(capabilityToModule("finance_write" as SchoolCapability), "finance");
  assert.equal(capabilityToModule("student_finance_read" as SchoolCapability), "finance");

  // Admissions capabilities
  assert.equal(capabilityToModule("admissions_read" as SchoolCapability), "admissions");
  assert.equal(capabilityToModule("admissions_write" as SchoolCapability), "admissions");

  // Teacher workspace
  assert.equal(capabilityToModule("teacher_workspace" as SchoolCapability), "academic");

  // Core capability returns null
  assert.equal(capabilityToModule("school_read" as SchoolCapability), null);
});