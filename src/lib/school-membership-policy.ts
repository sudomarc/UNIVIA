export type SchoolMemberRole = "director" | "admin" | "accountant" | "registrar" | "teacher" | "admissions" | "attendance_agent";

export type SchoolMembershipRecord = {
  school_id: string;
  role: string;
  status: string;
  teacher_id?: string | null;
};

const SCHOOL_MEMBER_ROLES: readonly SchoolMemberRole[] = [
  "director",
  "admin",
  "accountant",
  "registrar",
  "teacher",
  "admissions",
  "attendance_agent",
];

/** Only school directors and administrators manage the school team. */
export function canManageSchoolMembers(actorRole: unknown): boolean {
  return actorRole === "director" || actorRole === "admin";
}

/** Apply the same role-assignment matrix to invitations, links and updates. */
export function canAssignSchoolMemberRole(
  actorRole: unknown,
  targetRole: unknown,
): targetRole is SchoolMemberRole {
  if (!SCHOOL_MEMBER_ROLES.includes(targetRole as SchoolMemberRole)) return false;
  if (actorRole === "director") return targetRole !== "director";
  if (actorRole === "admin") {
    return targetRole === "accountant" || targetRole === "registrar" || targetRole === "teacher" || targetRole === "admissions" || targetRole === "attendance_agent";
  }
  return false;
}

export type MembershipConflict =
  | { kind: "none" }
  | { kind: "same_school"; membership: SchoolMembershipRecord }
  | { kind: "other_school"; memberships: SchoolMembershipRecord[] };

/**
 * Classify existing memberships before granting a new school association.
 * The database UNIQUE(user_id) constraint remains the final concurrency guard.
 */
export function classifySchoolMembershipConflict(
  memberships: readonly SchoolMembershipRecord[],
  requestedSchoolId: string,
): MembershipConflict {
  const sameSchool = memberships.find((membership) => membership.school_id === requestedSchoolId);
  if (sameSchool) return { kind: "same_school", membership: sameSchool };

  if (memberships.length > 0) {
    return { kind: "other_school", memberships: [...memberships] };
  }

  return { kind: "none" };
}

/** Normalize Supabase Auth invite errors into stable API error codes. */
export function invitationFailureCode(message: string | null | undefined): "compte_existant" | "invitation_impossible" {
  return message === "User already registered" ? "compte_existant" : "invitation_impossible";
}

export type SchoolMembershipResolution =
  | { kind: "platform_dev" }
  | { kind: "legacy_admin" }
  | { kind: "school_member"; membership: SchoolMembershipRecord & { role: SchoolMemberRole } }
  | { kind: "denied" };

export type SchoolMembershipResolutionInput = {
  platformRole: unknown;
  platformRoleActive: boolean;
  membership: SchoolMembershipRecord | null;
  membershipErrorCode?: string | null;
};

/**
 * Resolve the authorization principal from trusted platform role and membership
 * data. A missing table is the only condition that permits the legacy ADMIN
 * fallback; transient database errors, absent memberships and suspended
 * memberships fail closed.
 */
export function resolveSchoolMembership(
  input: SchoolMembershipResolutionInput,
): SchoolMembershipResolution {
  if (input.platformRole === "dev") {
    return input.platformRoleActive ? { kind: "platform_dev" } : { kind: "denied" };
  }

  // Explicit suspension always revokes access, even if another query field
  // also reports an error.
  const membership = input.membership;
  if (membership && membership.status !== "active") return { kind: "denied" };

  if (input.membershipErrorCode) {
    const membershipTableMissing =
      input.membershipErrorCode === "PGRST205" || input.membershipErrorCode === "42P01";
    if (membershipTableMissing && input.platformRole === "admin" && input.platformRoleActive) {
      return { kind: "legacy_admin" };
    }
    return { kind: "denied" };
  }

  if (!membership) return { kind: "denied" };
  if (!SCHOOL_MEMBER_ROLES.includes(membership.role as SchoolMemberRole)) {
    return { kind: "denied" };
  }

  return {
    kind: "school_member",
    membership: { ...membership, role: membership.role as SchoolMemberRole },
  };
}
