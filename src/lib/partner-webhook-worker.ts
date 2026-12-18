/**
 * Worker webhooks partenaires dormant (#435).
 *
 * Tant que les abonnements sont désactivés (défaut) ou révoqués, ou
 * tant qu'aucun coffre de secrets serveur ne fournit le secret de
 * signature (seul son hash est stocké), le worker ne fait AUCUN envoi
 * sortant : chaque livraison en file est supprimée proprement et
 * journalisée (`dead` + code d'erreur explicite), sans consommer de
 * tentative. Aucune URL réelle n'est jamais appelée par ce module.
 *
 * La construction de requête signée HMAC et l'anti-rejeu (fenêtre
 * temporelle + event_id unique) sont prouvés en local avec une cible
 * fictive injectée ; l'envoi réel exigera un contrat d'intégration
 * complet, un test sandbox et le coffre de secrets.
 */

import {
  MAX_WEBHOOK_ATTEMPTS,
  signWebhook,
  verifyWebhookSignature,
  webhookRetryDelaySeconds,
  type WebhookEnvelope,
} from "./partner-api.ts";

export type WebhookDeliveryState = {
  status: string;
  attempts: number;
  next_attempt_at: string | null;
};

export type WebhookDeliveryDecision =
  | { action: "suppress"; error_code: string }
  | { action: "wait"; next_attempt_at: string }
  | { action: "dead"; error_code: string }
  | { action: "ready" };

/**
 * Décision du worker pour une livraison, sans aucun effet de bord.
 * `secretAvailable` vaut false tant que le coffre de secrets n'existe
 * pas : même un abonnement actif ne peut pas être signé, donc rien
 * ne part.
 */
export function decideWebhookDelivery(input: {
  subscriptionStatus: string;
  delivery: WebhookDeliveryState;
  secretAvailable: boolean;
  nowIso: string;
}): WebhookDeliveryDecision {
  const { delivery } = input;
  if (delivery.status === "sent" || delivery.status === "dead") {
    return { action: "suppress", error_code: "livraison_terminee" };
  }
  if (input.subscriptionStatus !== "active") {
    return { action: "suppress", error_code: "webhooks_desactives" };
  }
  if (!input.secretAvailable) {
    return { action: "suppress", error_code: "coffre_secrets_absent" };
  }
  if (delivery.attempts >= MAX_WEBHOOK_ATTEMPTS) {
    return { action: "dead", error_code: "tentatives_epuisees" };
  }
  if (delivery.next_attempt_at && delivery.next_attempt_at > input.nowIso) {
    return { action: "wait", next_attempt_at: delivery.next_attempt_at };
  }
  return { action: "ready" };
}

export type SignedWebhookRequest = {
  url: string;
  method: "POST";
  headers: Record<string, string>;
  body: string;
};

/**
 * Construit la requête signée sans l'envoyer. Le corps est
 * l'enveloppe minimale (références, aucune donnée personnelle), la
 * signature HMAC horodatée permet au receveur de vérifier
 * l'authenticité et de rejeter les rejeux hors fenêtre.
 */
export function buildSignedWebhookRequest(input: {
  url: string;
  secret: string;
  envelope: WebhookEnvelope;
  nowSeconds: number;
}): SignedWebhookRequest {
  const body = JSON.stringify(input.envelope);
  return {
    url: input.url,
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-univia-event-id": input.envelope.id,
      "x-univia-signature": signWebhook(input.secret, input.nowSeconds, body),
    },
    body,
  };
}

/**
 * Garde anti-rejeu côté receveur, prouvée en local : signature valide
 * dans la fenêtre temporelle ET event_id jamais vu. Un rejeu exact
 * (même event_id) est refusé même avec une signature fraîche.
 */
export function acceptWebhookDelivery(input: {
  secret: string;
  signatureHeader: string;
  body: string;
  eventId: string;
  seenEventIds: ReadonlySet<string>;
  nowSeconds: number;
}): { ok: true } | { ok: false; error: string } {
  if (input.seenEventIds.has(input.eventId)) {
    return { ok: false, error: "evenement_deja_recu" };
  }
  if (
    !verifyWebhookSignature(
      input.secret,
      input.signatureHeader,
      input.body,
      input.nowSeconds
    )
  ) {
    return { ok: false, error: "signature_invalide_ou_expiree" };
  }
  return { ok: true };
}

/** Prochaine tentative après échec, ou abandon journalisé (null). */
export function nextWebhookAttemptAt(
  attemptsSoFar: number,
  nowIso: string
): string | null {
  const delay = webhookRetryDelaySeconds(Math.max(1, attemptsSoFar));
  if (delay === null) return null;
  return new Date(Date.parse(nowIso) + delay * 1000).toISOString();
}
