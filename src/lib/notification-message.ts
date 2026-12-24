/**
 * #586 — branchement WhatsApp/SMS SIMULÉ sur l'outbox DB existante (#221).
 *
 * Logique pure (dépendances injectées, testable sans base) :
 * - un message n'est mis en file que pour un événement confirmé du
 *   catalogue, un destinataire autorisé du tenant (rôle membre actif ou
 *   candidat de l'établissement) et un numéro E.164 explicite ;
 * - déduplication par (tenant, destinataire, événement, clé, canal),
 *   assurée par l'unicité de l'outbox ;
 * - le worker envoie uniquement via le fournisseur simulé journalisé
 *   (`provider: "simulated"`, `real_send: false`, statut `simulated`,
 *   jamais `sent`) : aucun message réel ne quitte la plateforme tant que
 *   la décision fournisseur/coût (#221) n'est pas prise ;
 * - retries bornés avec backoff exponentiel, repli SMS unique après
 *   échec définitif WhatsApp, journal de tentatives append-only.
 */

import {
  buildSimulatedMessage,
  resolveMessageDelivery,
  validateMessageEvent,
  type MessageChannel,
  type MessageEventCode,
  type MessagePreferences,
  type SimulatedSender,
} from "./notification-delivery.ts";
import {
  isRetryableDeliveryError,
  nextRetryDelaySeconds,
} from "./notification-events.ts";

/** Rôles membres autorisés par événement ; `candidate` = candidat du tenant. */
export const MESSAGE_RECIPIENT_ROLES: Record<
  MessageEventCode,
  readonly string[]
> = {
  "action_request.decided": [
    "director",
    "admin",
    "accountant",
    "registrar",
    "teacher",
    "admissions",
    "attendance_agent",
  ],
  "action_request.dormant_reminder": [
    "director",
    "admin",
    "accountant",
    "registrar",
    "teacher",
    "admissions",
    "attendance_agent",
  ],
  "candidate.decision_published": ["candidate"],
  "candidate.documents_requested": ["candidate"],
  "candidate.deadline_reminder": ["candidate"],
  "schedule.changed": ["director", "admin", "registrar", "teacher"],
  // Finances individuelles : comptabilité seule.
  "payment.validated": ["accountant"],
  "payment.overdue_alert": ["accountant"],
};

export function isMessageEventCode(code: string): code is MessageEventCode {
  return Object.prototype.hasOwnProperty.call(MESSAGE_RECIPIENT_ROLES, code);
}

export type MessageOutboxInsert = {
  school_id: string;
  recipient_user_id: string;
  event_code: MessageEventCode;
  dedupe_key: string;
  channel: MessageChannel;
  mandatory: boolean;
  status: "queued" | "suppressed";
  suppression_reason: string | null;
  payload: Record<string, string>;
  action_path: string;
};

export type EnqueueMessageDeps = {
  /** Rôle membre actif du destinataire dans le tenant, ou null. */
  lookupMemberRole: (
    schoolId: string,
    userId: string
  ) => Promise<string | null>;
  /** Le destinataire est-il candidat de cet établissement ? */
  isCandidateOfSchool: (schoolId: string, userId: string) => Promise<boolean>;
  getMessagePreferences: (userId: string) => Promise<MessagePreferences>;
  /** Insertion idempotente : renvoie les lignes réellement insérées. */
  insertOutbox: (rows: MessageOutboxInsert[]) => Promise<{ inserted: number }>;
};

export type EnqueueMessageResult =
  | { ok: true; inserted: number; replayed: boolean; skipped: string | null }
  | { ok: false; error: string };

/**
 * Met en file le canal message d'un événement déjà confirmé serveur.
 * Sans numéro explicite, aucune ligne n'est créée (l'in-app reste la
 * trace) ; numéro présent mais canaux fermés ou désabonnement : ligne
 * `suppressed` journalisée. Ne lève jamais.
 */
export async function enqueueSimulatedMessageRow(
  deps: EnqueueMessageDeps,
  input: {
    schoolId: string;
    schoolSlug: string;
    recipientUserId: string;
    event: {
      event_code: string;
      dedupe_key: string;
      payload?: Record<string, unknown>;
      action_path: string;
    };
  }
): Promise<EnqueueMessageResult> {
  if (!isMessageEventCode(input.event.event_code)) {
    return { ok: true, inserted: 0, replayed: false, skipped: "hors_catalogue_message" };
  }
  // Le catalogue message refuse ':' dans les valeurs (anti-injection) ;
  // la référence in-app « étudiant:frais » devient « étudiant-frais ».
  const payload = Object.fromEntries(
    Object.entries(input.event.payload ?? {}).map(([key, value]) => [
      key,
      typeof value === "string" ? value.replace(/:/g, "-") : value,
    ])
  );
  const validated = validateMessageEvent(
    { ...input.event, event_code: input.event.event_code, payload },
    input.schoolSlug
  );
  if (!validated.ok) return { ok: false, error: validated.error };
  try {
    const allowed = MESSAGE_RECIPIENT_ROLES[input.event.event_code];
    const role = await deps.lookupMemberRole(input.schoolId, input.recipientUserId);
    const authorized =
      (role !== null && allowed.includes(role)) ||
      (allowed.includes("candidate") &&
        (await deps.isCandidateOfSchool(input.schoolId, input.recipientUserId)));
    if (!authorized) {
      return { ok: false, error: "destinataire_hors_tenant" };
    }
    const preferences = await deps.getMessagePreferences(input.recipientUserId);
    if (!preferences.phone) {
      return { ok: true, inserted: 0, replayed: false, skipped: "sans_numero" };
    }
    const decision = resolveMessageDelivery({
      event: validated.value,
      preferences,
      mode: "simulated",
    });
    if (!decision.ok) return { ok: false, error: decision.error };
    const rows: MessageOutboxInsert[] = decision.decisions.map((item) => ({
      school_id: input.schoolId,
      recipient_user_id: input.recipientUserId,
      event_code: validated.value.event_code,
      dedupe_key: validated.value.dedupe_key,
      // Ligne supprimée sans canal : rattachée à whatsapp pour garder
      // l'unicité de déduplication, statut suppressed explicite.
      channel: item.channel ?? "whatsapp",
      mandatory: validated.value.mandatory,
      status: item.status,
      suppression_reason: item.reason,
      payload: validated.value.payload,
      action_path: validated.value.action_path,
    }));
    const { inserted } = await deps.insertOutbox(rows);
    return { ok: true, inserted, replayed: inserted === 0, skipped: null };
  } catch {
    return { ok: false, error: "outbox_indisponible" };
  }
}

export type DueMessageRow = {
  id: string;
  school_id: string;
  recipient_user_id: string;
  event_code: string;
  dedupe_key: string;
  channel: MessageChannel;
  attempts: number;
  payload: Record<string, string>;
  action_path: string;
};

export type MessageAttemptRecord = {
  outbox_id: string;
  attempt_no: number;
  channel: MessageChannel;
  outcome: "simulated" | "failed" | "suppressed";
  error_code: string | null;
  provider: "simulated";
  real_send: false;
  provider_message_id: string | null;
};

export type MessageWorkerDeps = {
  listDue: (schoolId: string, nowIso: string, limit: number) => Promise<DueMessageRow[]>;
  /** Tenant résolu côté serveur (nom/slug), jamais depuis la ligne. */
  getTenant: (
    schoolId: string
  ) => Promise<{ school_slug: string; school_name: string } | null>;
  getMessagePreferences: (userId: string) => Promise<MessagePreferences>;
  recordAttempt: (attempt: MessageAttemptRecord) => Promise<void>;
  updateOutbox: (
    id: string,
    patch: {
      status: string;
      attempts: number;
      next_attempt_at: string | null;
      last_error_code: string | null;
      suppression_reason?: string | null;
    }
  ) => Promise<void>;
  /** Insère le repli SMS (idempotent par unicité outbox). */
  insertOutbox: (rows: MessageOutboxInsert[]) => Promise<{ inserted: number }>;
  send: SimulatedSender;
};

export type MessageWorkerSummary = {
  processed: number;
  simulated: number;
  failed: number;
  dead: number;
  suppressed: number;
  fallback_enqueued: number;
};

const MESSAGE_NON_RETRYABLE = new Set([
  "adresse_invalide",
  "numero_invalide",
  "numero_non_inscrit",
  "destinataire_hors_tenant",
  "desabonnement",
  "message_hors_tenant",
]);

/**
 * Traite les lignes whatsapp/sms dues d'un tenant via le fournisseur
 * simulé. Le corps est recalculé côté serveur (tenant + catalogue) :
 * une ligne altérée est supprimée et journalisée, jamais envoyée.
 * Le numéro est relu dans les préférences au moment du traitement,
 * jamais stocké dans l'outbox.
 */
export async function processSimulatedMessageRows(
  deps: MessageWorkerDeps,
  input: { schoolId: string; now?: Date; limit?: number }
): Promise<MessageWorkerSummary> {
  const summary: MessageWorkerSummary = {
    processed: 0,
    simulated: 0,
    failed: 0,
    dead: 0,
    suppressed: 0,
    fallback_enqueued: 0,
  };
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const rows = await deps.listDue(input.schoolId, nowIso, input.limit ?? 50);
  const tenant = rows.length > 0 ? await deps.getTenant(input.schoolId) : null;

  for (const row of rows) {
    summary.processed += 1;
    const attemptNo = row.attempts + 1;
    const suppress = async (code: string) => {
      await deps.recordAttempt({
        outbox_id: row.id,
        attempt_no: attemptNo,
        channel: row.channel,
        outcome: "suppressed",
        error_code: code,
        provider: "simulated",
        real_send: false,
        provider_message_id: null,
      });
      await deps.updateOutbox(row.id, {
        status: "suppressed",
        attempts: attemptNo,
        next_attempt_at: null,
        last_error_code: code,
        suppression_reason: code,
      });
      summary.suppressed += 1;
    };

    if (!tenant || row.school_id !== input.schoolId || !isMessageEventCode(row.event_code)) {
      await suppress("message_hors_tenant");
      continue;
    }
    const validated = validateMessageEvent(
      {
        event_code: row.event_code,
        dedupe_key: row.dedupe_key,
        payload: row.payload,
        action_path: row.action_path,
      },
      tenant.school_slug
    );
    if (!validated.ok) {
      await suppress("message_hors_tenant");
      continue;
    }
    const preferences = await deps.getMessagePreferences(row.recipient_user_id);
    const phone = preferences.phone;
    if (!phone || !/^\+[1-9]\d{6,14}$/.test(phone)) {
      await suppress("numero_invalide");
      continue;
    }
    let body: string;
    try {
      body = buildSimulatedMessage(validated.value, {
        school_id: row.school_id,
        school_slug: tenant.school_slug,
        school_name: tenant.school_name,
        app_base_url: null,
      });
    } catch {
      await suppress("message_hors_tenant");
      continue;
    }

    try {
      const result = await deps.send({
        outbox_id: row.id,
        school_id: row.school_id,
        channel: row.channel,
        phone,
        body,
        dedupe_key: row.dedupe_key,
      });
      if (!result.ok) throw new Error(result.error_code);
      await deps.recordAttempt({
        outbox_id: row.id,
        attempt_no: attemptNo,
        channel: row.channel,
        outcome: "simulated",
        error_code: null,
        provider: "simulated",
        real_send: false,
        provider_message_id: result.provider_message_id,
      });
      await deps.updateOutbox(row.id, {
        // Jamais 'sent' : rien n'a quitté la plateforme.
        status: "simulated",
        attempts: attemptNo,
        next_attempt_at: null,
        last_error_code: null,
      });
      summary.simulated += 1;
    } catch (error) {
      const errorCode =
        error instanceof Error && /^[a-z0-9_]{1,120}$/.test(error.message)
          ? error.message
          : "delivrance_echouee";
      await deps.recordAttempt({
        outbox_id: row.id,
        attempt_no: attemptNo,
        channel: row.channel,
        outcome: "failed",
        error_code: errorCode,
        provider: "simulated",
        real_send: false,
        provider_message_id: null,
      });
      const retryable =
        isRetryableDeliveryError(errorCode) &&
        !MESSAGE_NON_RETRYABLE.has(errorCode);
      const delay = retryable ? nextRetryDelaySeconds(attemptNo) : null;
      if (delay !== null) {
        await deps.updateOutbox(row.id, {
          status: "failed",
          attempts: attemptNo,
          next_attempt_at: new Date(now.getTime() + delay * 1000).toISOString(),
          last_error_code: errorCode,
        });
        summary.failed += 1;
      } else {
        await deps.updateOutbox(row.id, {
          status: "dead",
          attempts: attemptNo,
          next_attempt_at: null,
          last_error_code: errorCode,
        });
        summary.dead += 1;
        if (row.channel === "whatsapp" && preferences.sms_enabled) {
          const { inserted } = await deps.insertOutbox([
            {
              school_id: row.school_id,
              recipient_user_id: row.recipient_user_id,
              event_code: validated.value.event_code,
              dedupe_key: row.dedupe_key,
              channel: "sms",
              mandatory: validated.value.mandatory,
              status: "queued",
              suppression_reason: null,
              payload: validated.value.payload,
              action_path: row.action_path,
            },
          ]);
          summary.fallback_enqueued += inserted;
        }
      }
    }
  }
  return summary;
}
