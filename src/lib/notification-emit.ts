/**
 * Branchement des notifications sur les transitions métier (#221).
 *
 * Une émission n'a lieu qu'après confirmation serveur de la transition.
 * L'outbox est idempotente (clé de dédoublonnage par transition) et le
 * worker ne fait aucun envoi réel : sans fournisseur e-mail configuré,
 * le canal e-mail est journalisé supprimé, jamais simulé comme envoyé.
 * L'in-app est marqué délivré dans l'outbox (visible par le destinataire
 * via les API authentifiées), avec journal de tentatives append-only.
 */
import {
  emailSafePayload,
  isRetryableDeliveryError,
  nextRetryDelaySeconds,
  resolveDelivery,
  validateNotificationEvent,
  type NotificationEventInput,
  type NotificationPreferences,
} from "./notification-events.ts";
import { isDecisionStatus, type ApplicationStatus } from "./admissions.ts";

export type CandidateTransition = {
  applicationId: string;
  reference: string;
  schoolSlug: string;
  from: ApplicationStatus;
  to: ApplicationStatus;
  /** Échéance pièces complémentaires (ISO), si connue. */
  deadline?: string | null;
};

/**
 * Mappe une transition candidature confirmée vers l'événement du
 * catalogue, ou null si la transition ne notifie pas le candidat.
 * La clé de dédoublonnage est stable par transition : rejouer la même
 * confirmation ne crée aucun doublon.
 */
export function candidateTransitionEvent(
  transition: CandidateTransition
): NotificationEventInput | null {
  const { applicationId, reference, schoolSlug, from, to } = transition;
  const action_path = `/${schoolSlug}/admissions`;
  if (to === "submitted" && (from === "draft" || from === "additional_docs_requested")) {
    return {
      event_code: "candidate.application_submitted",
      dedupe_key: `app:${applicationId}:submitted:${from}`,
      payload: { reference, status: to },
      action_path,
    };
  }
  if (to === "additional_docs_requested") {
    return {
      event_code: "candidate.documents_requested",
      dedupe_key: `app:${applicationId}:documents:${from}`,
      payload: {
        reference,
        status: to,
        ...(transition.deadline ? { deadline: transition.deadline } : {}),
      },
      action_path,
    };
  }
  if (isDecisionStatus(to)) {
    return {
      event_code: "candidate.decision_published",
      dedupe_key: `app:${applicationId}:decision:${to}`,
      payload: { reference, status: to },
      action_path,
    };
  }
  if (to === "under_review" || to === "converted") {
    return {
      event_code: "candidate.stage_changed",
      dedupe_key: `app:${applicationId}:stage:${from}:${to}`,
      payload: { reference, from_status: from, to_status: to },
      action_path,
    };
  }
  return null;
}

/**
 * Alerte d'échéance dépassée (#316) vers la comptabilité, via l'outbox
 * (#221) : clé de dédoublonnage stable par palier de retard, rejouer la
 * génération ne crée aucun doublon. Contenu minimal (référence, échéance,
 * palier), aucune sanction automatique, aucun envoi réel.
 */
export function overdueAlertEvent(input: {
  studentId: string;
  feeId: string;
  dueDate: string;
  thresholdDays: number;
  schoolSlug: string;
}): NotificationEventInput {
  return {
    event_code: "payment.overdue_alert",
    dedupe_key: `overdue:${input.studentId}:${input.feeId}:${input.dueDate}:${input.thresholdDays}`,
    payload: {
      reference: `${input.studentId}:${input.feeId}`,
      deadline: input.dueDate,
      threshold: String(input.thresholdDays),
    },
    action_path: `/${input.schoolSlug}/accounting`,
  };
}

/**
 * Alerte d'échéance dépassée vers l'étudiant concerné (#316), lecture
 * seule : payload minimal (échéance + palier, aucun montant, aucun nom,
 * aucune référence financière), lien vers son portail de consultation.
 * Aucune sanction, aucun blocage, aucun envoi réel (in-app uniquement ;
 * le canal message simulé reste réservé à la comptabilité).
 */
export function overdueStudentAlertEvent(input: {
  studentId: string;
  feeId: string;
  dueDate: string;
  thresholdDays: number;
  schoolSlug: string;
}): NotificationEventInput {
  return {
    event_code: "payment.overdue_alert",
    dedupe_key: `overdue-student:${input.studentId}:${input.feeId}:${input.dueDate}:${input.thresholdDays}`,
    payload: {
      deadline: input.dueDate,
      threshold: String(input.thresholdDays),
    },
    action_path: `/${input.schoolSlug}/student-portal`,
  };
}

export type OutboxRow = {
  school_id: string;
  recipient_user_id: string;
  event_code: string;
  dedupe_key: string;
  channel: string;
  mandatory: boolean;
  status: string;
  suppression_reason: string | null;
  payload: Record<string, string>;
  action_path: string;
};

export type EmitDeps = {
  getPreferences: (userId: string) => Promise<NotificationPreferences>;
  /** Insertion idempotente : renvoie les lignes réellement insérées. */
  insertOutbox: (rows: OutboxRow[]) => Promise<{ inserted: number }>;
};

export type EmitResult =
  | { ok: true; inserted: number; replayed: boolean }
  | { ok: false; error: string };

/**
 * Émet un événement confirmé dans l'outbox. Aucun fournisseur e-mail
 * n'est configuré : le canal e-mail est supprimé et journalisé comme
 * tel. Ne lève jamais : l'appelant a déjà confirmé sa transition et ne
 * doit pas la faire échouer pour une notification indisponible.
 */
export async function emitNotificationEvent(
  deps: EmitDeps,
  input: {
    schoolId: string;
    schoolSlug: string;
    recipientUserId: string;
    event: NotificationEventInput;
  }
): Promise<EmitResult> {
  const validated = validateNotificationEvent(input.event, input.schoolSlug);
  if (!validated.ok) return { ok: false, error: validated.error };
  const event = validated.value;
  try {
    const preferences = await deps.getPreferences(input.recipientUserId);
    const decisions = resolveDelivery(event, preferences, false);
    const rows: OutboxRow[] = decisions.map((decision) => ({
      school_id: input.schoolId,
      recipient_user_id: input.recipientUserId,
      event_code: event.event_code,
      dedupe_key: event.dedupe_key,
      channel: decision.channel,
      mandatory: event.mandatory,
      status: decision.status,
      suppression_reason: decision.reason,
      payload:
        decision.channel === "email" ? emailSafePayload(event) : event.payload,
      action_path: event.action_path,
    }));
    const { inserted } = await deps.insertOutbox(rows);
    return { ok: true, inserted, replayed: inserted === 0 };
  } catch {
    return { ok: false, error: "outbox_indisponible" };
  }
}

export type DueOutboxRow = {
  id: string;
  channel: string;
  status: string;
  attempts: number;
  payload: Record<string, string>;
  action_path: string;
};

export type WorkerDeps = {
  listDue: (nowIso: string, limit: number) => Promise<DueOutboxRow[]>;
  recordAttempt: (attempt: {
    outbox_id: string;
    attempt_no: number;
    outcome: "sent" | "failed" | "suppressed";
    error_code: string | null;
  }) => Promise<void>;
  updateOutbox: (
    id: string,
    patch: {
      status: string;
      attempts: number;
      next_attempt_at: string | null;
      last_error_code: string | null;
      sent_at: string | null;
      suppression_reason?: string | null;
    }
  ) => Promise<void>;
  /**
   * Envoi e-mail réel. Null tant qu'aucun fournisseur n'est configuré :
   * le worker supprime alors le canal, il ne simule aucun envoi.
   */
  sendEmail: ((row: DueOutboxRow) => Promise<void>) | null;
};

export type WorkerSummary = {
  processed: number;
  sent: number;
  suppressed: number;
  failed: number;
  dead: number;
};

/**
 * Traite les lignes dues de l'outbox. Retries bornés avec backoff
 * exponentiel plafonné ; erreur non réessayable ou plafond atteint =
 * dead/suppressed journalisé, jamais de boucle infinie ni de doublon
 * (une tentative par numéro, journal append-only).
 */
export async function processNotificationOutbox(
  deps: WorkerDeps,
  options: { now?: Date; limit?: number } = {}
): Promise<WorkerSummary> {
  const now = options.now ?? new Date();
  const rows = await deps.listDue(now.toISOString(), options.limit ?? 50);
  const summary: WorkerSummary = {
    processed: 0,
    sent: 0,
    suppressed: 0,
    failed: 0,
    dead: 0,
  };
  for (const row of rows) {
    summary.processed += 1;
    const attemptNo = row.attempts + 1;
    if (row.channel === "email" && deps.sendEmail === null) {
      await deps.recordAttempt({
        outbox_id: row.id,
        attempt_no: attemptNo,
        outcome: "suppressed",
        error_code: "fournisseur_email_non_configure",
      });
      await deps.updateOutbox(row.id, {
        status: "suppressed",
        attempts: attemptNo,
        next_attempt_at: null,
        last_error_code: "fournisseur_email_non_configure",
        sent_at: null,
        suppression_reason: "fournisseur_email_non_configure",
      });
      summary.suppressed += 1;
      continue;
    }
    try {
      if (row.channel === "email" && deps.sendEmail) {
        await deps.sendEmail(row);
      }
      // in_app : la délivrance est l'inscription dans l'outbox lue par
      // les API authentifiées du destinataire.
      await deps.recordAttempt({
        outbox_id: row.id,
        attempt_no: attemptNo,
        outcome: "sent",
        error_code: null,
      });
      await deps.updateOutbox(row.id, {
        status: "sent",
        attempts: attemptNo,
        next_attempt_at: null,
        last_error_code: null,
        sent_at: now.toISOString(),
      });
      summary.sent += 1;
    } catch (error) {
      const errorCode =
        error instanceof Error && /^[a-z0-9_]{1,120}$/.test(error.message)
          ? error.message
          : "delivrance_echouee";
      const delay = isRetryableDeliveryError(errorCode)
        ? nextRetryDelaySeconds(attemptNo)
        : null;
      await deps.recordAttempt({
        outbox_id: row.id,
        attempt_no: attemptNo,
        outcome: "failed",
        error_code: errorCode,
      });
      if (delay === null) {
        await deps.updateOutbox(row.id, {
          status: "dead",
          attempts: attemptNo,
          next_attempt_at: null,
          last_error_code: errorCode,
          sent_at: null,
        });
        summary.dead += 1;
      } else {
        await deps.updateOutbox(row.id, {
          status: "failed",
          attempts: attemptNo,
          next_attempt_at: new Date(now.getTime() + delay * 1000).toISOString(),
          last_error_code: errorCode,
          sent_at: null,
        });
        summary.failed += 1;
      }
    }
  }
  return summary;
}

/**
 * Alerte de seuil quota (#211) vers les responsables autorisés :
 * métrique/état/période uniquement, aucune donnée d'étudiant.
 * Avertissement seul tant que la politique de blocage n'est pas
 * décidée par Patrick ; aucun envoi réel (in-app).
 */
export function quotaAlertEvent(input: {
  metric: string;
  state: string;
  period: string;
  schoolSlug: string;
}): NotificationEventInput {
  return {
    event_code: "quota.threshold_alert",
    dedupe_key: `quota:${input.metric}:${input.period}:${input.state}`,
    payload: {
      reference: input.metric,
      metric: input.metric,
      state: input.state,
      period: input.period,
    },
    action_path: `/${input.schoolSlug}/subscription`,
  };
}
