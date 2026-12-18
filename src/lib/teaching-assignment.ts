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

/** Rôles qui gèrent les séances (création/annulation) ; l'enseignant lit les siennes. */
export function canManageSessions(role: string): boolean {
  return ["director", "admin", "registrar"].includes(role);
}

export function canReadSessions(role: string): boolean {
  return canManageSessions(role) || role === "teacher";
}

export type SessionInput = {
  starts_at: string;
  ends_at: string;
  room: string | null;
  room_capacity: number | null;
};

export type SessionRecurrenceRule = {
  frequency: "weekly";
  interval_weeks: number;
  /** Nombre total d'occurrences, première comprise. Borne explicite. */
  occurrences: number;
};

export type SessionOccurrence = {
  index: number;
  starts_at: string;
  ends_at: string;
};

/** Garde-fous de génération : jamais plus d'un an de séances hebdomadaires. */
export const MAX_SESSION_OCCURRENCES = 52;
export const MAX_RECURRENCE_INTERVAL_WEEKS = 4;

/**
 * Validation d'une règle de récurrence explicite (#182).
 * Une seule fréquence est supportée (hebdomadaire, toutes les 1 à 4
 * semaines) avec un nombre d'occurrences borné : aucune séance n'est
 * inventée hors de la règle fournie par l'établissement.
 */
export function checkSessionRecurrence(input: {
  frequency?: unknown;
  interval_weeks?: unknown;
  occurrences?: unknown;
}): { ok: true; value: SessionRecurrenceRule } | { ok: false; error: string } {
  if (input.frequency !== "weekly") {
    return { ok: false, error: "recurrence_frequence_invalide" };
  }
  const interval = Number(input.interval_weeks ?? 1);
  if (
    !Number.isInteger(interval) ||
    interval < 1 ||
    interval > MAX_RECURRENCE_INTERVAL_WEEKS
  ) {
    return { ok: false, error: "recurrence_intervalle_invalide" };
  }
  const occurrences = Number(input.occurrences);
  if (
    !Number.isInteger(occurrences) ||
    occurrences < 2 ||
    occurrences > MAX_SESSION_OCCURRENCES
  ) {
    return { ok: false, error: "recurrence_occurrences_invalides" };
  }
  return {
    ok: true,
    value: { frequency: "weekly", interval_weeks: interval, occurrences },
  };
}

/**
 * Expansion déterministe d'une récurrence hebdomadaire à partir du
 * premier créneau. L'ajout de semaines entières préserve l'heure
 * locale dans les fuseaux sans changement d'heure (dont
 * Africa/Conakry). Aucune occurrence hors règle n'est produite.
 */
export function expandSessionRecurrence(
  first: { starts_at: string; ends_at: string },
  rule: SessionRecurrenceRule
): SessionOccurrence[] {
  const start = Date.parse(first.starts_at);
  const end = Date.parse(first.ends_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return [];
  const stepMs = rule.interval_weeks * 7 * 24 * 60 * 60 * 1000;
  const occurrences: SessionOccurrence[] = [];
  for (let index = 0; index < rule.occurrences; index += 1) {
    occurrences.push({
      index,
      starts_at: new Date(start + index * stepMs).toISOString(),
      ends_at: new Date(end + index * stepMs).toISOString(),
    });
  }
  return occurrences;
}

/** Validation d'entrée d'une séance datée (avant contrôle de conflit). */
export function checkSessionInput(input: {
  starts_at?: unknown;
  ends_at?: unknown;
  room?: unknown;
  room_capacity?: unknown;
}): { ok: true; value: SessionInput } | { ok: false; error: string } {
  const startsAt = typeof input.starts_at === "string" ? input.starts_at : "";
  const endsAt = typeof input.ends_at === "string" ? input.ends_at : "";
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
    return { ok: false, error: "creneau_invalide" };
  }
  // Une séance ne dépasse pas une journée : garde-fou, pas une règle métier.
  if (end - start > 24 * 60 * 60 * 1000) {
    return { ok: false, error: "creneau_trop_long" };
  }
  const room =
    input.room === undefined || input.room === null || input.room === ""
      ? null
      : typeof input.room === "string"
        ? input.room.trim()
        : null;
  if (input.room != null && input.room !== "" && (room === null || room.length > 120)) {
    return { ok: false, error: "salle_invalide" };
  }
  const capacity =
    input.room_capacity === undefined || input.room_capacity === null
      ? null
      : Number(input.room_capacity);
  if (capacity !== null && (!Number.isInteger(capacity) || capacity <= 0 || capacity > 100000)) {
    return { ok: false, error: "capacite_invalide" };
  }
  return {
    ok: true,
    value: {
      starts_at: new Date(start).toISOString(),
      ends_at: new Date(end).toISOString(),
      room,
      room_capacity: capacity,
    },
  };
}
