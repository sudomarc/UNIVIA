/**
 * Planification et idempotence des relances financières (Issue #316).
 *
 * Ce module est pur : il ne lit ni n'écrit en base et n'envoie aucune
 * notification. Il produit les clés d'idempotence, les relances à créer et les
 * relances à annuler lorsqu'une obligation est soldée, annulée ou que son
 * échéance change.
 *
 * Aucune décision de sanction ou de blocage n'est prise ici.
 */

import {
  isBusinessDay,
  isRemindable,
  type Obligation,
} from "./finance-obligations.ts";

export type ReminderRecipientType = "student" | "accountant";
export type ReminderChannel = "in_app" | "email" | "push" | "sms";
export type ReminderReason = "echeance_depassee" | "echeance_proche" | "relance_manuelle";
export type ReminderResult = "pending" | "sent" | "failed" | "skipped" | "cancelled";

export type StudentContact = {
  email?: string | null;
  phone?: string | null;
};

export type PlannedReminder = {
  recipient_type: ReminderRecipientType;
  student_id: string | null;
  fee_id: string | null;
  recipient_user_id: string | null;
  recipient_label: string | null;
  channel: ReminderChannel;
  reason: ReminderReason;
  due_date: string | null;
  amount_gnf: number;
  idempotency_key: string;
};

export type SkippedReminder = {
  student_id: string;
  fee_id: string;
  reason: "contact_indisponible" | "canal_non_configure";
};

export type ReminderPlanOptions = {
  schoolId: string;
  today: string;
  studentContacts?: Record<string, StudentContact | undefined>;
  studentChannels?: ReminderChannel[];
  accountantUserIds?: string[];
  accountantChannel?: ReminderChannel;
  businessDaysOnly?: boolean;
  nonWorkingWeekdays?: number[];
  minDaysOverdue?: number;
  /** Cycle de regroupement comptable (par défaut la date locale). */
  accountantCycle?: string;
};

export type ExistingReminder = {
  id: string;
  recipient_type: ReminderRecipientType;
  student_id: string | null;
  fee_id: string | null;
  due_date: string | null;
  result: ReminderResult;
};

export type ReminderPlan = {
  reminders: PlannedReminder[];
  skipped: SkippedReminder[];
  /** Vrai si la règle locale interdit l'envoi ce jour. */
  blockedByBusinessDay: boolean;
};

/** Hash FNV-1a déterministe, sans dépendance runtime. */
export function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * Clé d'idempotence stable. Elle n'inclut pas la date d'envoi : relancer le
 * calcul le même jour ou plus tard ne crée pas une seconde relance pour la
 * même obligation, le même destinataire et la même échéance. Un changement
 * d'échéance produit une nouvelle clé ; l'ancienne relance est annulée.
 */
export function reminderIdempotencyKey(parts: {
  schoolId: string;
  recipientType: ReminderRecipientType;
  recipientRef: string;
  studentId?: string | null;
  feeId?: string | null;
  channel: ReminderChannel;
  reason: ReminderReason;
  dueDate?: string | null;
  cycle?: string | null;
}): string {
  const canonical = [
    parts.schoolId,
    parts.recipientType,
    parts.recipientRef,
    parts.studentId ?? "",
    parts.feeId ?? "",
    parts.channel,
    parts.reason,
    parts.dueDate ?? "",
    parts.cycle ?? "",
  ].join("|");
  return stableHash(canonical);
}

function normalizeContact(value: string | null | undefined): string | null {
  const contact = typeof value === "string" ? value.trim() : "";
  return contact.length > 0 ? contact : null;
}

function contactFor(channel: ReminderChannel, contact: StudentContact | undefined): string | null {
  if (channel === "email") return normalizeContact(contact?.email);
  if (channel === "sms") return normalizeContact(contact?.phone);
  return null;
}

/**
 * Construit les relances étudiantes pour les obligations échues.
 * Une relance est créée par obligation et par canal disponible. Si aucun
 * contact n'existe, l'obligation est signalée comme ignorée, sans bloquer les
 * autres relances ni modifier l'accès de l'étudiant.
 */
export function planStudentReminders(
  obligations: Obligation[],
  options: ReminderPlanOptions
): ReminderPlan {
  const today = options.today;
  const businessDaysOnly = options.businessDaysOnly === true;
  const nonWorkingWeekdays = options.nonWorkingWeekdays ?? [];
  if (businessDaysOnly && !isBusinessDay(today, nonWorkingWeekdays)) {
    return { reminders: [], skipped: [], blockedByBusinessDay: true };
  }

  const channels =
    options.studentChannels && options.studentChannels.length > 0
      ? options.studentChannels.filter((channel) => channel === "email" || channel === "sms")
      : (["email"] as ReminderChannel[]);
  const effectiveChannels = channels.length > 0 ? channels : (["email"] as ReminderChannel[]);

  const reminders: PlannedReminder[] = [];
  const skipped: SkippedReminder[] = [];

  for (const obligation of obligations) {
    if (!isRemindable(obligation, { minDaysOverdue: options.minDaysOverdue })) continue;
    const contact = options.studentContacts?.[obligation.student_id];

    let plannedForObligation = false;
    for (const channel of effectiveChannels) {
      const recipient = contactFor(channel, contact);
      if (!recipient) continue;
      plannedForObligation = true;
      reminders.push({
        recipient_type: "student",
        student_id: obligation.student_id,
        fee_id: obligation.fee_id,
        recipient_user_id: null,
        recipient_label: recipient,
        channel,
        reason: "echeance_depassee",
        due_date: obligation.echeance,
        amount_gnf: obligation.solde_gnf,
        idempotency_key: reminderIdempotencyKey({
          schoolId: options.schoolId,
          recipientType: "student",
          recipientRef: obligation.student_id,
          studentId: obligation.student_id,
          feeId: obligation.fee_id,
          channel,
          reason: "echeance_depassee",
          dueDate: obligation.echeance,
        }),
      });
    }
    if (!plannedForObligation) {
      skipped.push({
        student_id: obligation.student_id,
        fee_id: obligation.fee_id,
        reason: contact ? "canal_non_configure" : "contact_indisponible",
      });
    }
  }

  return { reminders, skipped, blockedByBusinessDay: false };
}

/**
 * Une seule relance comptable agrégée par cycle et par destinataire. Elle ne
 * contient aucun détail individuel dans son identifiant et peut être envoyée
 * via le système de notifications métier.
 */
export function planAccountantReminders(
  obligations: Obligation[],
  options: ReminderPlanOptions
): ReminderPlan {
  const today = options.today;
  const businessDaysOnly = options.businessDaysOnly === true;
  const nonWorkingWeekdays = options.nonWorkingWeekdays ?? [];
  if (businessDaysOnly && !isBusinessDay(today, nonWorkingWeekdays)) {
    return { reminders: [], skipped: [], blockedByBusinessDay: true };
  }

  const overdue = obligations.filter((obligation) =>
    isRemindable(obligation, { minDaysOverdue: options.minDaysOverdue })
  );
  if (overdue.length === 0) return { reminders: [], skipped: [], blockedByBusinessDay: false };

  const recipients = [...new Set(options.accountantUserIds ?? [])].filter(Boolean);
  const channel = options.accountantChannel ?? "in_app";
  const cycle = options.accountantCycle ?? today;
  const amount = overdue.reduce((total, obligation) => total + obligation.solde_gnf, 0);

  return {
    reminders: recipients.map((userId) => ({
      recipient_type: "accountant",
      student_id: null,
      fee_id: null,
      recipient_user_id: userId,
      recipient_label: null,
      channel,
      reason: "echeance_depassee",
      due_date: null,
      amount_gnf: amount,
      idempotency_key: reminderIdempotencyKey({
        schoolId: options.schoolId,
        recipientType: "accountant",
        recipientRef: userId,
        channel,
        reason: "echeance_depassee",
        cycle,
      }),
    })),
    skipped: [],
    blockedByBusinessDay: false,
  };
}

/** Sépare les relances nouvelles des doublons déjà persistés. */
export function dedupePlannedReminders(
  plans: PlannedReminder[],
  existingKeys: Iterable<string>
): { fresh: PlannedReminder[]; duplicates: PlannedReminder[] } {
  const seen = new Set(existingKeys);
  const fresh: PlannedReminder[] = [];
  const duplicates: PlannedReminder[] = [];
  for (const plan of plans) {
    if (seen.has(plan.idempotency_key)) {
      duplicates.push(plan);
      continue;
    }
    seen.add(plan.idempotency_key);
    fresh.push(plan);
  }
  return { fresh, duplicates };
}

export type ReminderCancellation = {
  id: string;
  reason: "obligation_soldee" | "obligation_annulee" | "echeance_modifiee" | "plus_de_retard";
};

/**
 * Identifie les relances en attente ou en échec devenues contradictoires.
 * Une relance déjà envoyée n'est jamais réécrite : on ne peut pas annuler un
 * message parti. Seules les relances `pending`/`failed` sont annulées.
 */
export function reconcileReminders(
  existing: ExistingReminder[],
  obligations: Obligation[]
): ReminderCancellation[] {
  const byStudentFee = new Map<string, Obligation>();
  for (const obligation of obligations) {
    byStudentFee.set(`${obligation.student_id}:${obligation.fee_id}`, obligation);
  }
  const hasOverdue = obligations.some((obligation) => isRemindable(obligation));

  const cancellations: ReminderCancellation[] = [];
  for (const reminder of existing) {
    if (reminder.result !== "pending" && reminder.result !== "failed") continue;

    if (reminder.recipient_type === "accountant") {
      if (!hasOverdue) {
        cancellations.push({ id: reminder.id, reason: "plus_de_retard" });
      }
      continue;
    }

    if (!reminder.student_id || !reminder.fee_id) {
      cancellations.push({ id: reminder.id, reason: "obligation_annulee" });
      continue;
    }
    const obligation = byStudentFee.get(`${reminder.student_id}:${reminder.fee_id}`);
    if (!obligation || obligation.statut === "annule") {
      cancellations.push({ id: reminder.id, reason: "obligation_annulee" });
      continue;
    }
    if (obligation.statut === "solde" || obligation.solde_gnf <= 0) {
      cancellations.push({ id: reminder.id, reason: "obligation_soldee" });
      continue;
    }
    if ((obligation.echeance ?? null) !== (reminder.due_date ?? null)) {
      cancellations.push({ id: reminder.id, reason: "echeance_modifiee" });
      continue;
    }
    if (!isRemindable(obligation)) {
      cancellations.push({ id: reminder.id, reason: "plus_de_retard" });
    }
  }
  return cancellations;
}

export const MAX_REMINDER_ATTEMPTS = 5;
const RETRY_BASE_MS = 5 * 60_000;
const RETRY_MAX_MS = 24 * 60 * 60_000;

/** Backoff exponentiel borné, calculé depuis la date de référence. */
export function nextRetryAt(attempts: number, now: Date | string = new Date()): string {
  const base = typeof now === "string" ? new Date(now) : now;
  const safeBase = Number.isNaN(base.getTime()) ? new Date() : base;
  const exponent = Math.max(0, Math.min(MAX_REMINDER_ATTEMPTS, Math.trunc(attempts)));
  const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** exponent);
  return new Date(safeBase.getTime() + delay).toISOString();
}

export function canRetry(attempts: number, maxAttempts = MAX_REMINDER_ATTEMPTS): boolean {
  return Number.isFinite(attempts) && attempts >= 0 && attempts < maxAttempts;
}
