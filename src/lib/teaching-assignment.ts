/**
 * Affectations pédagogiques datées, groupes et séances (#182).
 *
 * Une affectation enseignant–UE/EC–groupe vaut pour une période
 * explicite ; hors période, l'enseignant ne saisit ni notes ni
 * présences pour ce périmètre. La clôture exige un motif et est
 * historisée. Les conflits de séance (enseignant, salle, groupe)
 * sont détectés côté serveur avant enregistrement, intervalles
 * semi-ouverts : deux séances adjacentes ne sont pas en conflit.
 */

export type AssignmentPeriod = {
  starts_on: string | null; // YYYY-MM-DD
  ends_on: string | null;
  is_active: boolean;
  closed_at?: string | null;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidAssignmentPeriod(
  startsOn: string | null,
  endsOn: string | null
): boolean {
  if (startsOn !== null && !DATE.test(startsOn)) return false;
  if (endsOn !== null && !DATE.test(endsOn)) return false;
  if (startsOn !== null && endsOn !== null && endsOn < startsOn) return false;
  return true;
}

/** L'affectation couvre-t-elle cette date (fuseau établissement, jour civil) ? */
export function assignmentCoversDate(assignment: AssignmentPeriod, date: string): boolean {
  if (!assignment.is_active || assignment.closed_at) return false;
  if (!DATE.test(date)) return false;
  if (assignment.starts_on && date < assignment.starts_on) return false;
  if (assignment.ends_on && date > assignment.ends_on) return false;
  return true;
}

export type AssignmentCloseDecision =
  | { allowed: true }
  | { allowed: false; error: string };

export function checkAssignmentClose(input: {
  role: string;
  assignment: AssignmentPeriod;
  reason?: string | null;
}): AssignmentCloseDecision {
  if (!["registrar", "director", "admin"].includes(input.role)) {
    return { allowed: false, error: "role_non_autorise" };
  }
  if (!input.assignment.is_active || input.assignment.closed_at) {
    return { allowed: false, error: "affectation_deja_cloturee" };
  }
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < 3 || reason.length > 500) {
    return { allowed: false, error: "motif_requis" };
  }
  return { allowed: true };
}

export type SessionSlot = {
  id?: string;
  teacher_id: string | null;
  group_id: string | null;
  room: string | null;
  room_capacity?: number | null;
  group_size?: number | null;
  starts_at: string; // ISO
  ends_at: string;
};

export type SessionConflict = {
  kind: "teacher" | "room" | "group" | "capacity" | "invalid";
  other_id: string | null;
  message: string;
};

function normalizeRoom(value: string | null): string {
  return value?.trim().toLocaleLowerCase() ?? "";
}

/** Conflit bloquant de séance, détecté avant enregistrement. */
export function findSessionConflict(
  candidate: SessionSlot,
  existing: readonly SessionSlot[]
): SessionConflict | null {
  const start = Date.parse(candidate.starts_at);
  const end = Date.parse(candidate.ends_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
    return { kind: "invalid", other_id: null, message: "creneau_invalide" };
  }
  if (
    candidate.room_capacity != null &&
    candidate.group_size != null &&
    candidate.group_size > candidate.room_capacity
  ) {
    return { kind: "capacity", other_id: null, message: "capacite_salle_insuffisante" };
  }
  for (const other of existing) {
    if (candidate.id && other.id === candidate.id) continue;
    const otherStart = Date.parse(other.starts_at);
    const otherEnd = Date.parse(other.ends_at);
    if (!Number.isFinite(otherStart) || !Number.isFinite(otherEnd)) continue;
    const overlap = start < otherEnd && end > otherStart;
    if (!overlap) continue;
    if (candidate.teacher_id && candidate.teacher_id === other.teacher_id) {
      return { kind: "teacher", other_id: other.id ?? null, message: "conflit_enseignant" };
    }
    if (candidate.group_id && candidate.group_id === other.group_id) {
      return { kind: "group", other_id: other.id ?? null, message: "conflit_groupe" };
    }
    const room = normalizeRoom(candidate.room);
    if (room && room === normalizeRoom(other.room)) {
      return { kind: "room", other_id: other.id ?? null, message: "conflit_salle" };
    }
  }
  return null;
}
