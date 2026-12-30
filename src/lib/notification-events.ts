/**
 * Socle de notifications métier (#221) : catalogue d'événements confirmés
 * côté serveur, outbox idempotente et délivrabilité observable.
 *
 * Règles : une notification n'existe qu'après confirmation serveur d'un
 * événement métier du catalogue ; les événements obligatoires ignorent le
 * désabonnement, les optionnels respectent les préférences ; l'e-mail
 * reste désactivé tant qu'aucun fournisseur n'est réellement configuré
 * (aucun envoi réel depuis ce module) et son contenu ne contient jamais
 * de donnée sensible, seulement une référence et un lien authentifié.
 */

export type NotificationEventChannel = "in_app" | "email";

export type NotificationEventRule = {
  /** Obligatoire : le désabonnement ne peut pas le supprimer. */
  mandatory: boolean;
  channels: readonly NotificationEventChannel[];
  /** Seules ces clés de payload sont acceptées (valeurs texte courtes). */
  payloadKeys: readonly string[];
};

export const NOTIFICATION_EVENT_CATALOG: Record<
  string,
  NotificationEventRule
> = {
  "candidate.application_submitted": {
    mandatory: true,
    channels: ["in_app", "email"],
    payloadKeys: ["reference", "status"],
  },
  "candidate.documents_requested": {
    mandatory: true,
    channels: ["in_app", "email"],
    payloadKeys: ["reference", "status", "deadline"],
  },
  "candidate.deadline_reminder": {
    mandatory: false,
    channels: ["in_app", "email"],
    payloadKeys: ["reference", "deadline"],
  },
  "candidate.decision_published": {
    mandatory: true,
    channels: ["in_app", "email"],
    payloadKeys: ["reference", "status"],
  },
  "candidate.stage_changed": {
    mandatory: false,
    channels: ["in_app"],
    payloadKeys: ["reference", "from_status", "to_status"],
  },
  "enrollment.validated": {
    mandatory: true,
    channels: ["in_app", "email"],
    payloadKeys: ["reference", "status"],
  },
  "grade.results_published": {
    mandatory: true,
    channels: ["in_app"],
    payloadKeys: ["reference", "period"],
  },
  "payment.validated": {
    mandatory: true,
    channels: ["in_app"],
    payloadKeys: ["reference", "status"],
  },
  "payment.overdue_alert": {
    mandatory: true,
    channels: ["in_app"],
    payloadKeys: ["reference", "deadline", "threshold"],
  },
  "action_request.decided": {
    mandatory: true,
    channels: ["in_app"],
    payloadKeys: ["reference", "status", "type"],
  },
  "schedule.changed": {
    mandatory: false,
    channels: ["in_app"],
    payloadKeys: ["reference", "starts_at"],
  },
  "guardian.monthly_attendance_report": {
    mandatory: true,
    channels: ["in_app"],
    payloadKeys: ["reference", "period"],
  },
  "quota.threshold_alert": {
    mandatory: true,
    channels: ["in_app"],
    payloadKeys: ["reference", "metric", "state", "period"],
  },
  "finance.monthly_report_generated": {
    mandatory: true,
    channels: ["in_app"],
    payloadKeys: ["reference", "period"],
  },
};

export type NotificationEventInput = {
  event_code: string;
  dedupe_key: string;
  payload?: Record<string, unknown>;
  action_path: string;
};

export type ValidatedNotificationEvent = {
  event_code: string;
  dedupe_key: string;
  mandatory: boolean;
  channels: readonly NotificationEventChannel[];
  payload: Record<string, string>;
  action_path: string;
};

const DEDUPE_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$/;

/**
 * Lien interne sécurisé : chemin absolu du tenant uniquement, jamais
 * d'URL externe, de protocole relatif ou de traversée.
 */
export function isSafeActionPath(path: string, schoolSlug: string): boolean {
  if (!/^[a-z0-9-]{1,80}$/.test(schoolSlug)) return false;
  if (path.length > 300 || path.includes("\\") || path.includes("..")) {
    return false;
  }
  if (!path.startsWith(`/${schoolSlug}/`)) return false;
  return /^\/[A-Za-z0-9/_-]+(\?[A-Za-z0-9_=&%-]+)?$/.test(path);
}

export function validateNotificationEvent(
  input: NotificationEventInput,
  schoolSlug: string
):
  | { ok: true; value: ValidatedNotificationEvent }
  | { ok: false; error: string } {
  const rule = NOTIFICATION_EVENT_CATALOG[input.event_code];
  if (!rule) return { ok: false, error: "evenement_non_catalogue" };
  if (!DEDUPE_KEY.test(input.dedupe_key ?? "")) {
    return { ok: false, error: "cle_dedoublonnage_invalide" };
  }
  if (!isSafeActionPath(input.action_path ?? "", schoolSlug)) {
    return { ok: false, error: "lien_action_non_autorise" };
  }
  const payload = input.payload ?? {};
  const entries = Object.entries(payload);
  if (
    entries.some(
      ([key, value]) =>
        !rule.payloadKeys.includes(key) ||
        typeof value !== "string" ||
        value.length === 0 ||
        value.length > 200
    )
  ) {
    return { ok: false, error: "payload_notification_invalide" };
  }
  return {
    ok: true,
    value: {
      event_code: input.event_code,
      dedupe_key: input.dedupe_key,
      mandatory: rule.mandatory,
      channels: rule.channels,
      payload: Object.fromEntries(entries) as Record<string, string>,
      action_path: input.action_path,
    },
  };
}

export type NotificationPreferences = {
  in_app_enabled: boolean;
  email_enabled: boolean;
  /** Catégories désabonnées (messages non obligatoires uniquement). */
  opted_out_events?: readonly string[];
};

export type DeliveryDecision = {
  channel: NotificationEventChannel;
  status: "queued" | "suppressed";
  reason: string | null;
};

/**
 * Décide, canal par canal, ce qui est mis en file. L'e-mail n'est mis en
 * file que si un fournisseur est réellement configuré ; sinon il est
 * journalisé comme supprimé, jamais simulé comme envoyé.
 */
export function resolveDelivery(
  event: ValidatedNotificationEvent,
  preferences: NotificationPreferences,
  emailProviderConfigured: boolean
): DeliveryDecision[] {
  return event.channels.map((channel) => {
    if (channel === "email" && !emailProviderConfigured) {
      return {
        channel,
        status: "suppressed",
        reason: "fournisseur_email_non_configure",
      };
    }
    if (!event.mandatory) {
      if (preferences.opted_out_events?.includes(event.event_code)) {
        return { channel, status: "suppressed", reason: "desabonnement" };
      }
      if (channel === "in_app" && !preferences.in_app_enabled) {
        return { channel, status: "suppressed", reason: "preference_in_app" };
      }
      if (channel === "email" && !preferences.email_enabled) {
        return { channel, status: "suppressed", reason: "preference_email" };
      }
    }
    return { channel, status: "queued", reason: null };
  });
}

/**
 * Contenu e-mail minimal : référence et lien authentifié seulement.
 * Aucun document, montant, note ou renseignement sensible.
 */
export function emailSafePayload(
  event: ValidatedNotificationEvent
): Record<string, string> {
  const safe: Record<string, string> = { action_path: event.action_path };
  if (event.payload.reference) safe.reference = event.payload.reference;
  return safe;
}

export const MAX_DELIVERY_ATTEMPTS = 5;

const NON_RETRYABLE = new Set([
  "adresse_invalide",
  "destinataire_hors_tenant",
  "fournisseur_email_non_configure",
  "desabonnement",
]);

export function isRetryableDeliveryError(errorCode: string): boolean {
  return !NON_RETRYABLE.has(errorCode);
}

/** Backoff exponentiel plafonné, en secondes ; null = abandon (dead). */
export function nextRetryDelaySeconds(attempt: number): number | null {
  if (attempt < 1 || attempt >= MAX_DELIVERY_ATTEMPTS) return null;
  return Math.min(3600, 60 * 2 ** (attempt - 1));
}
