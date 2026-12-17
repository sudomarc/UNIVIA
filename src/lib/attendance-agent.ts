/**
 * Agent de pointage (#458) — logique pure des affectations limitées.
 *
 * Un agent ne peut lister ni scanner que les cours qui lui sont
 * explicitement affectés, pendant la période de validité de
 * l'affectation, et tant qu'elle n'est pas révoquée. Toute absence
 * d'affectation active signifie aucun accès (fail-closed).
 */

export type AttendanceAgentAssignment = {
  course_id: string;
  valid_from: string | null;
  valid_until: string | null;
  revoked_at: string | null;
};

/** Seules la Direction et l'Administration gèrent les affectations. */
export function canManageAttendanceAgentAssignments(role: unknown): boolean {
  return role === "director" || role === "admin";
}

export function isAssignmentActive(
  assignment: AttendanceAgentAssignment,
  now: Date,
): boolean {
  if (assignment.revoked_at) return false;
  const instant = now.getTime();
  if (assignment.valid_from) {
    const from = Date.parse(assignment.valid_from);
    if (Number.isNaN(from) || instant < from) return false;
  }
  if (assignment.valid_until) {
    const until = Date.parse(assignment.valid_until);
    if (Number.isNaN(until) || instant > until) return false;
  }
  return true;
}

/** Course ids the agent may currently scan; empty means no access. */
export function activeAssignedCourseIds(
  assignments: readonly AttendanceAgentAssignment[],
  now: Date,
): string[] {
  return [
    ...new Set(
      assignments
        .filter((assignment) => isAssignmentActive(assignment, now))
        .map((assignment) => assignment.course_id),
    ),
  ];
}
