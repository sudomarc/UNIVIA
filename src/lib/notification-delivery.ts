/**
 * #586 — fournisseur WhatsApp/SMS simulé sur l'outbox existante (#221).
 *
 * Décision Patrick du 2026-12-30 (#221) : WhatsApp d'abord, SMS en
 * secours. Le fournisseur et le coût de l'envoi réel restent à décider :
 * par défaut et par construction, ce module ne peut fonctionner qu'en mode
 * `simulated`. Toute tentative de mode `live` est refusée (fail closed),
 * chaque message journalisé porte `provider: "simulated"` et
 * `real_send: false`, et aucun appel réseau n'est effectué.
 *
 * Le contenu d'un message est minimal : libellé d'événement, référence et
 * lien interne du tenant. Les noms d'élèves, montants, notes et données
 * d'un autre établissement n'y figurent jamais. Branché à l'outbox base
 * de données en simulation uniquement (notification-message.ts +
 * notification-outbox-server.ts, bloc F) ; l'envoi réel exige la décision
 * fournisseur/coût (#221) et un message reçu sur un vrai téléphone
 * (#586). Le lien est vérifié avec
 * `isSafeActionPath` et le corps est recalculé côté serveur avant l'envoi,
 * ce qui empêche toute injection de contenu tiers dans la file.
 */

import {
  isRetryableDeliveryError,
  isSafeActionPath,
  nextRetryDelaySeconds,
} from "./notification-events.ts";

export type MessageChannel = "whatsapp" | "sms";
export type SendMode = "simulated" | "live";

/**
 * Politique de canal décidée par Patrick le 2026-12-30 (#221) :
 * WhatsApp est le canal principal, le SMS n'intervient qu'en secours
 * (WhatsApp désactivé par l'utilisateur, ou échec définitif/épuisement
 * des retries WhatsApp) — jamais en double envoi simultané. Le mode
 * reste `simulated` et `real_send` reste false tant que le fournisseur
 * et le coût de l'envoi réel ne sont pas décidés et migrés.
 */
export const MESSAGE_CHANNEL_POLICY = {
  primary: "whatsapp",
  fallback: "sms",
  mode: "simulated",
  real_send: false,
  decided_by: "Patrick",
  decided_on: "2026-12-30",
} as const;

/**
 * Préférences par défaut d'un nouvel utilisateur : WhatsApp et son
 * secours SMS activés, mais aucun numéro n'est deviné — sans
 * `phone_e164` explicite, tout message est supprimé et journalisé
 * (`numero_invalide`). L'utilisateur peut désactiver chaque canal.
 */
export const DEFAULT_MESSAGE_PREFERENCES: MessagePreferences = {
  phone: null,
  whatsapp_enabled: true,
  sms_enabled: true,
  opted_out_events: [],
};

export type MessageEventCode =
  | "action_request.decided"
  | "action_request.dormant_reminder"
  | "candidate.decision_published"
  | "candidate.documents_requested"
  | "candidate.deadline_reminder"
  | "schedule.changed"
  | "payment.validated"
  | "payment.overdue_alert";

type MessageEventRule = {
  mandatory: boolean;
  label: string;
  payloadKeys: readonly string[];
};

/** Sous-catalogue actionnable de l'outbox, limité aux événements confirmés. */
export const MESSAGE_EVENT_CATALOG: Record<MessageEventCode, MessageEventRule> = {
  "action_request.decided": {
    mandatory: true,
    label: "Decision a traiter",
    payloadKeys: ["reference", "status", "type"],
  },
  "action_request.dormant_reminder": {
    mandatory: true,
    label: "Demande en attente",
    payloadKeys: ["reference", "age_hours"],
  },
  "candidate.decision_published": {
    mandatory: true,
    label: "Decision de candidature",
    payloadKeys: ["reference", "status"],
  },
  "candidate.documents_requested": {
    mandatory: true,
    label: "Pieces complementaires demandees",
    payloadKeys: ["reference", "status", "deadline"],
  },
  "candidate.deadline_reminder": {
    mandatory: false,
    label: "Echeance proche",
    payloadKeys: ["reference", "deadline"],
  },
  "schedule.changed": {
    mandatory: false,
    label: "Changement de cours",
    payloadKeys: ["reference", "starts_at"],
  },
  "payment.validated": {
    mandatory: true,
    label: "Paiement valide",
    payloadKeys: ["reference", "status"],
  },
  "payment.overdue_alert": {
    mandatory: true,
    label: "Echeance depassee",
    payloadKeys: ["reference", "deadline", "threshold"],
  },
};

export type MessageEventInput = {
  event_code: MessageEventCode;
  dedupe_key: string;
  payload?: Record<string, unknown>;
  action_path: string;
};

export type ValidatedMessageEvent = {
  event_code: MessageEventCode;
  dedupe_key: string;
  mandatory: boolean;
  label: string;
  payload: Record<string, string>;
  action_path: string;
};

export type MessageTenant = {
  school_id: string;
  school_slug: string;
  school_name: string;
  /** Base publique HTTPS optionnelle ; aucune URL par défaut. */
  app_base_url?: string | null;
};

export type MessagePreferences = {
  phone: string | null;
  whatsapp_enabled: boolean;
  sms_enabled: boolean;
  /** Événements non obligatoires désabonnés. */
  opted_out_events?: readonly string[];
};

const DEDUPE_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$/;
const PHONE_E164 = /^\+[1-9]\d{6,14}$/;
const SAFE_TEXT = /^[\p{L}\p{N} .,':/-]+$/u;

/**
 * Rappel de demande dormante (scénario 8 « file qui dort », #586/#533) :
 * clé de dédoublonnage stable par demande et par palier, obligatoire pour
 * réveiller le traitant même s'il s'est désabonné des rappels optionnels.
 */
export function dormantReminderEvent(input: {
  requestId: string;
  schoolSlug: string;
  ageHours: number;
}): MessageEventInput {
  if (!/^[A-Za-z0-9_-]{3,80}$/.test(input.requestId)) {
    throw new Error("identifiant_demande_invalide");
  }
  if (!Number.isFinite(input.ageHours) || input.ageHours < 48) {
    throw new Error("palier_rappel_invalide");
  }
  // Palier de 48 h : un seul rappel par palier, jamais un par heure.
  const hours = Math.floor(input.ageHours / 48) * 48;
  return {
    event_code: "action_request.dormant_reminder",
    dedupe_key: `dormant:${input.requestId}:${hours}h`,
    payload: { reference: input.requestId, age_hours: String(hours) },
    action_path: `/${input.schoolSlug}/dashboard`,
  };
}

export function validateMessageEvent(
  input: MessageEventInput,
  schoolSlug: string
):
  | { ok: true; value: ValidatedMessageEvent }
  | { ok: false; error: string } {
  const rule = MESSAGE_EVENT_CATALOG[input.event_code];
  if (!rule) return { ok: false, error: "evenement_non_catalogue" };
  if (!DEDUPE_KEY.test(input.dedupe_key ?? "")) {
    return { ok: false, error: "cle_dedoublonnage_invalide" };
  }
  if (!isSafeActionPath(input.action_path ?? "", schoolSlug)) {
    return { ok: false, error: "lien_action_non_autorise" };
  }
  const entries = Object.entries(input.payload ?? {});
  if (
    entries.some(
      ([key, value]) =>
        !rule.payloadKeys.includes(key) ||
        typeof value !== "string" ||
        value.length === 0 ||
        value.length > 80 ||
        !SAFE_TEXT.test(value)
    )
  ) {
    return { ok: false, error: "payload_message_invalide" };
  }
  return {
    ok: true,
    value: {
      event_code: input.event_code,
      dedupe_key: input.dedupe_key,
      mandatory: rule.mandatory,
      label: rule.label,
      payload: Object.fromEntries(entries) as Record<string, string>,
      action_path: input.action_path,
    },
  };
}

/**
 * Corps du message : aucune donnée personnelle, aucun montant, aucune note,
 * uniquement le libellé, la référence et le lien du tenant. Recalculé côté
 * serveur avant chaque tentative : une ligne modifiée dans la file ne peut
 * pas transporter le contenu d'un autre établissement.
 */
export function buildSimulatedMessage(
  event: ValidatedMessageEvent,
  tenant: MessageTenant
): string {
  if (!/^[a-z0-9-]{1,80}$/.test(tenant.school_slug)) {
    throw new Error("tenant_invalide");
  }
  const name = tenant.school_name.replace(/\s+/g, " ").trim();
  if (
    name.length < 2 ||
    name.length > 80 ||
    !SAFE_TEXT.test(name) ||
    /[[\]/]/.test(name)
  ) {
    throw new Error("tenant_invalide");
  }
  if (!isSafeActionPath(event.action_path, tenant.school_slug)) {
    throw new Error("lien_action_non_autorise");
  }
  let base = "";
  if (tenant.app_base_url) {
    try {
      const url = new URL(tenant.app_base_url);
      if (url.protocol !== "https:" || url.username || url.password) {
        throw new Error("base_url_invalide");
      }
      base = url.origin;
    } catch {
      throw new Error("base_url_invalide");
    }
  }
  const reference = event.payload.reference ? ` (${event.payload.reference})` : "";
  return `[UNIVIA ${name}] ${event.label}${reference} - ${base}${event.action_path}`;
}

export type MessageDeliveryDecision = {
  channel: MessageChannel | null;
  status: "queued" | "suppressed";
  reason: string | null;
};

/**
 * WhatsApp primaire, SMS en secours. Les événements obligatoires ignorent
 * le désabonnement ; les optionnels le respectent. Aucun envoi n'est mis
 * en file sans numéro valide ni en mode non simulé.
 */
export function resolveMessageDelivery(input: {
  event: ValidatedMessageEvent;
  preferences: MessagePreferences;
  mode: SendMode;
}): {
  ok: true;
  decisions: MessageDeliveryDecision[];
} | { ok: false; error: string } {
  if (input.mode !== "simulated") {
    return { ok: false, error: "envoi_reel_non_autorise" };
  }
  const { event, preferences } = input;
  const optedOut =
    !event.mandatory &&
    (preferences.opted_out_events?.includes(event.event_code) ?? false);
  if (optedOut) {
    return {
      ok: true,
      decisions: [{ channel: null, status: "suppressed", reason: "desabonnement" }],
    };
  }
  const phone = preferences.phone;
  if (!phone || !PHONE_E164.test(phone)) {
    return {
      ok: true,
      decisions: [{ channel: null, status: "suppressed", reason: "numero_invalide" }],
    };
  }
  // WhatsApp primaire : le SMS n'est qu'un repli après échec définitif
  // WhatsApp (voir worker), jamais un second envoi simultané.
  const decisions: MessageDeliveryDecision[] = [];
  if (preferences.whatsapp_enabled) {
    decisions.push({ channel: "whatsapp", status: "queued", reason: null });
  } else if (preferences.sms_enabled) {
    decisions.push({ channel: "sms", status: "queued", reason: null });
  }
  if (decisions.length === 0) {
    return {
      ok: true,
      decisions: [{ channel: null, status: "suppressed", reason: "preference_canal" }],
    };
  }
  return { ok: true, decisions };
}

export type MessageOutboxRow = {
  id: string;
  school_id: string;
  school_slug: string;
  /** Nom d'affichage résolu côté serveur depuis le tenant, jamais du client. */
  school_name: string;
  app_base_url: string | null;
  recipient_user_id: string;
  event_code: MessageEventCode;
  dedupe_key: string;
  channel: MessageChannel;
  mandatory: boolean;
  status: "queued" | "suppressed" | "sent" | "failed" | "dead";
  suppression_reason: string | null;
  attempts: number;
  next_attempt_at: string | null;
  last_error_code: string | null;
  sent_at: string | null;
  phone: string;
  /** Repli SMS autorisé par les préférences au moment de l'inscription. */
  sms_fallback_enabled: boolean;
  payload: Record<string, string>;
  body: string;
  action_path: string;
};

export type MessageAttempt = {
  outbox_id: string;
  attempt_no: number;
  channel: MessageChannel;
  outcome: "sent" | "failed" | "suppressed";
  error_code: string | null;
  /** Toujours `simulated` : aucun fournisseur réel n'est intégré. */
  provider: "simulated";
  /** Toujours false : aucun message n'a réellement quitté la plateforme. */
  real_send: false;
};

export type SimulatedOutboundMessage = {
  outbox_id: string;
  school_id: string;
  channel: MessageChannel;
  phone: string;
  body: string;
  dedupe_key: string;
};

export type SimulatedSendResult =
  | { ok: true; provider_message_id: string; provider: "simulated"; real_send: false }
  | { ok: false; error_code: string };

export type SimulatedSender = (
  message: SimulatedOutboundMessage
) => Promise<SimulatedSendResult>;

/**
 * Fournisseur simulé : journal append-only en mémoire, jamais d'appel
 * réseau. `failWith` permet de prouver retries, backoff et repli SMS dans
 * les tests avec des erreurs déterministes.
 */
export function createSimulatedProvider(options?: {
  failWith?: string | ((message: SimulatedOutboundMessage, attemptNo: number) => string | null);
}): {
  send: SimulatedSender;
  journal: Array<MessageAttempt & { provider_message_id: string | null }>;
} {
  const journal: Array<MessageAttempt & { provider_message_id: string | null }> = [];
  const attemptByOutbox = new Map<string, number>();
  const send: SimulatedSender = async (message) => {
    const attemptNo = (attemptByOutbox.get(message.outbox_id) ?? 0) + 1;
    attemptByOutbox.set(message.outbox_id, attemptNo);
    const failure =
      typeof options?.failWith === "function"
        ? options.failWith(message, attemptNo)
        : options?.failWith ?? null;
    if (failure) {
      journal.push({
        outbox_id: message.outbox_id,
        attempt_no: attemptNo,
        channel: message.channel,
        outcome: "failed",
        error_code: failure,
        provider: "simulated",
        real_send: false,
        provider_message_id: null,
      });
      return { ok: false, error_code: failure };
    }
    const provider_message_id = `sim:${message.school_id}:${message.dedupe_key}:${message.channel}`;
    journal.push({
      outbox_id: message.outbox_id,
      attempt_no: attemptNo,
      channel: message.channel,
      outcome: "sent",
      error_code: null,
      provider: "simulated",
      real_send: false,
      provider_message_id,
    });
    return { ok: true, provider_message_id, provider: "simulated", real_send: false };
  };
  return { send, journal };
}

export type EnqueueMessageInput = {
  tenant: MessageTenant;
  recipientUserId: string;
  preferences: MessagePreferences;
  event: MessageEventInput;
  mode: SendMode;
  nowIso: string;
  newId: () => string;
};

export type MessageOutboxStore = {
  rows: MessageOutboxRow[];
  attempts: MessageAttempt[];
};

/**
 * Insère une notification dans la file (idempotente par tenant,
 * destinataire, événement, clé et canal). L'appelant doit avoir résolu le
 * destinataire et ses préférences dans le tenant (ce module en mémoire ne
 * peut pas vérifier l'appartenance en base) ; le lien d'action, lui, est
 * revérifié ici contre le slug du tenant.
 */
export function enqueueSimulatedMessage(
  store: MessageOutboxStore,
  input: EnqueueMessageInput
):
  | { ok: true; inserted: number; replayed: boolean; rows: MessageOutboxRow[] }
  | { ok: false; error: string } {
  if (input.mode !== "simulated") {
    return { ok: false, error: "envoi_reel_non_autorise" };
  }
  if (input.recipientUserId.length < 3 || input.recipientUserId.includes(":")) {
    return { ok: false, error: "destinataire_hors_tenant" };
  }
  const validated = validateMessageEvent(input.event, input.tenant.school_slug);
  if (!validated.ok) return { ok: false, error: validated.error };
  let body: string;
  try {
    body = buildSimulatedMessage(validated.value, input.tenant);
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error && /^[a-z0-9_]{1,120}$/.test(error.message)
          ? error.message
          : "tenant_invalide",
    };
  }
  const decision = resolveMessageDelivery({
    event: validated.value,
    preferences: input.preferences,
    mode: input.mode,
  });
  if (!decision.ok) return { ok: false, error: decision.error };
  const inserted: MessageOutboxRow[] = [];
  for (const item of decision.decisions) {
    if (item.channel === null) {
      const row: MessageOutboxRow = {
        id: input.newId(),
        school_id: input.tenant.school_id,
        school_slug: input.tenant.school_slug,
        school_name: input.tenant.school_name.replace(/\s+/g, " ").trim(),
        app_base_url: input.tenant.app_base_url ?? null,
        recipient_user_id: input.recipientUserId,
        event_code: validated.value.event_code,
        dedupe_key: validated.value.dedupe_key,
        channel: "whatsapp",
        mandatory: validated.value.mandatory,
        status: "suppressed",
        suppression_reason: item.reason,
        attempts: 0,
        next_attempt_at: null,
        last_error_code: item.reason,
        sent_at: null,
        phone: input.preferences.phone ?? "",
        sms_fallback_enabled: input.preferences.sms_enabled,
        payload: validated.value.payload,
        body,
        action_path: validated.value.action_path,
      };
      const exists = store.rows.some(
        (r) =>
          r.school_id === row.school_id &&
          r.recipient_user_id === row.recipient_user_id &&
          r.event_code === row.event_code &&
          r.dedupe_key === row.dedupe_key &&
          r.channel === row.channel
      );
      if (!exists) {
        store.rows.push(row);
        inserted.push(row);
      }
      continue;
    }
    const row: MessageOutboxRow = {
      id: input.newId(),
      school_id: input.tenant.school_id,
      school_slug: input.tenant.school_slug,
      school_name: input.tenant.school_name.replace(/\s+/g, " ").trim(),
      app_base_url: input.tenant.app_base_url ?? null,
      recipient_user_id: input.recipientUserId,
      event_code: validated.value.event_code,
      dedupe_key: validated.value.dedupe_key,
      channel: item.channel,
      mandatory: validated.value.mandatory,
      status: item.status,
      suppression_reason: item.reason,
      attempts: 0,
      next_attempt_at: item.status === "queued" ? input.nowIso : null,
      last_error_code: item.reason,
      sent_at: null,
      phone: input.preferences.phone ?? "",
      sms_fallback_enabled: input.preferences.sms_enabled,
      payload: validated.value.payload,
      body,
      action_path: validated.value.action_path,
    };
    const exists = store.rows.some(
      (r) =>
        r.school_id === row.school_id &&
        r.recipient_user_id === row.recipient_user_id &&
        r.event_code === row.event_code &&
        r.dedupe_key === row.dedupe_key &&
        r.channel === row.channel
    );
    if (!exists) {
      store.rows.push(row);
      inserted.push(row);
    }
  }
  return {
    ok: true,
    inserted: inserted.length,
    replayed: inserted.length === 0,
    rows: inserted,
  };
}

export type MessageWorkerSummary = {
  processed: number;
  sent: number;
  failed: number;
  dead: number;
  suppressed: number;
  fallback_enqueued: number;
};

export type MessageWorkerDeps = {
  store: MessageOutboxStore;
  send: SimulatedSender;
  mode: SendMode;
  now?: Date;
  limit?: number;
  newId: () => string;
};

/**
 * Traite la file WhatsApp/SMS. Chaque tentative est journalisée
 * append-only ; les erreurs réessayables suivent le backoff de l'outbox
 * (#221), plafonné à 5 tentatives. En cas d'échec définitif ou épuisement
 * des tentatives WhatsApp, un unique repli SMS est inscrit s'il est activé,
 * sans jamais doubler un message déjà délivré.
 */
export async function processSimulatedMessageOutbox(
  deps: MessageWorkerDeps
): Promise<MessageWorkerSummary> {
  const summary: MessageWorkerSummary = {
    processed: 0,
    sent: 0,
    failed: 0,
    dead: 0,
    suppressed: 0,
    fallback_enqueued: 0,
  };
  if (deps.mode !== "simulated") {
    return summary;
  }
  const now = deps.now ?? new Date();
  const nowIso = now.toISOString();
  const due = deps.store.rows
    .filter(
      (row) =>
        (row.status === "queued" || row.status === "failed") &&
        (!row.next_attempt_at || row.next_attempt_at <= nowIso)
    )
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, deps.limit ?? 50);

  for (const row of due) {
    summary.processed += 1;
    const attemptNo = row.attempts + 1;
    // Recalcul exact du corps côté serveur : toute altération de la file
    // (nom d'un autre établissement, lien externe, contenu injecté) est
    // supprimée et journalisée avant tout envoi.
    try {
      const validated = validateMessageEvent(
        {
          event_code: row.event_code,
          dedupe_key: row.dedupe_key,
          payload: row.payload,
          action_path: row.action_path,
        },
        row.school_slug
      );
      if (!validated.ok) throw new Error(validated.error);
      const expectedBody = buildSimulatedMessage(validated.value, {
        school_id: row.school_id,
        school_slug: row.school_slug,
        school_name: row.school_name,
        app_base_url: row.app_base_url,
      });
      if (row.body !== expectedBody) {
        throw new Error("message_hors_tenant");
      }
    } catch {
      deps.store.attempts.push({
        outbox_id: row.id,
        attempt_no: attemptNo,
        channel: row.channel,
        outcome: "suppressed",
        error_code: "message_hors_tenant",
        provider: "simulated",
        real_send: false,
      });
      row.status = "suppressed";
      row.suppression_reason = "message_hors_tenant";
      row.attempts = attemptNo;
      row.next_attempt_at = null;
      row.last_error_code = "message_hors_tenant";
      summary.suppressed += 1;
      continue;
    }

    try {
      const result = await deps.send({
        outbox_id: row.id,
        school_id: row.school_id,
        channel: row.channel,
        phone: row.phone,
        body: row.body,
        dedupe_key: row.dedupe_key,
      });
      if (!result.ok) {
        throw new Error(result.error_code);
      }
      deps.store.attempts.push({
        outbox_id: row.id,
        attempt_no: attemptNo,
        channel: row.channel,
        outcome: "sent",
        error_code: null,
        provider: "simulated",
        real_send: false,
      });
      row.status = "sent";
      row.attempts = attemptNo;
      row.next_attempt_at = null;
      row.last_error_code = null;
      row.sent_at = nowIso;
      summary.sent += 1;
    } catch (error) {
      const errorCode =
        error instanceof Error && /^[a-z0-9_]{1,120}$/.test(error.message)
          ? error.message
          : "delivrance_echouee";
      const MESSAGE_NON_RETRYABLE = new Set([
        "adresse_invalide",
        "numero_invalide",
        "numero_non_inscrit",
        "destinataire_hors_tenant",
        "desabonnement",
      ]);
      const retryable =
        isRetryableDeliveryError(errorCode) && !MESSAGE_NON_RETRYABLE.has(errorCode);
      const delay = retryable ? nextRetryDelaySeconds(attemptNo) : null;
      deps.store.attempts.push({
        outbox_id: row.id,
        attempt_no: attemptNo,
        channel: row.channel,
        outcome: "failed",
        error_code: errorCode,
        provider: "simulated",
        real_send: false,
      });
      if (delay !== null) {
        row.status = "failed";
        row.attempts = attemptNo;
        row.next_attempt_at = new Date(now.getTime() + delay * 1000).toISOString();
        row.last_error_code = errorCode;
        summary.failed += 1;
      } else {
        row.status = "dead";
        row.attempts = attemptNo;
        row.next_attempt_at = null;
        row.last_error_code = errorCode;
        summary.dead += 1;
        if (row.channel === "whatsapp") {
          const hasSms = deps.store.rows.some(
            (r) =>
              r.school_id === row.school_id &&
              r.recipient_user_id === row.recipient_user_id &&
              r.event_code === row.event_code &&
              r.dedupe_key === row.dedupe_key &&
              r.channel === "sms"
          );
          if (!hasSms && row.sms_fallback_enabled && /^\+[1-9]\d{6,14}$/.test(row.phone)) {
            deps.store.rows.push({
              ...row,
              id: deps.newId(),
              channel: "sms",
              status: "queued",
              suppression_reason: null,
              attempts: 0,
              next_attempt_at: nowIso,
              last_error_code: null,
              sent_at: null,
            });
            summary.fallback_enqueued += 1;
          }
        }
      }
    }
  }
  return summary;
}
