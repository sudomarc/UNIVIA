import type { LocalEvent } from "./local-store.ts";
import type { ProjectionSink } from "./sync-worker.ts";

/**
 * Connecteur cloud lecture seule : pousse les événements + la projection
 * familles vers l'endpoint UNIVIA, avec le jeton propre à l'école.
 * Aucun pull, aucune écriture inverse : le cloud ne réécrit jamais l'école.
 * Le jeton vient de l'environnement du service, jamais du dépôt.
 */
export function createCloudProjectionSink(config: {
  endpoint: string;
  schoolToken: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  projection?: () => unknown;
  allowInsecureLoopback?: boolean;
}): ProjectionSink {
  const url = new URL(config.endpoint);
  const loopback = ["127.0.0.1", "localhost", "::1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(config.allowInsecureLoopback && loopback)) {
    throw new Error("cloud_endpoint_tls_required");
  }
  if (url.username || url.password) throw new Error("cloud_endpoint_credentials_forbidden");
  if (!/^univia_sync_[a-f0-9]{16}\.[A-Za-z0-9_-]{43}$/.test(config.schoolToken ?? "")) {
    throw new Error("cloud_school_token_required");
  }
  const fetcher = config.fetcher ?? fetch;
  const timeoutMs = config.timeoutMs ?? 30_000;

  return {
    async push({ schoolId, events }: { schoolId: string; events: LocalEvent[] }) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetcher(url.toString(), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json",
            authorization: `Bearer ${config.schoolToken}`,
          },
          body: JSON.stringify({
            schoolId,
            events: events.map((event) => ({
              eventId: event.eventId,
              type: event.type,
              payload: event.payload,
              createdAt: event.createdAt,
            })),
            projection: config.projection ? config.projection() : undefined,
          }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`cloud_http_${response.status}`);
        const body = (await response.json()) as { acceptedEventIds?: unknown; accepted?: unknown };
        const accepted = body.acceptedEventIds ?? body.accepted;
        if (!Array.isArray(accepted) || !accepted.every((id) => typeof id === "string")) {
          throw new Error("cloud_ack_invalid");
        }
        return { acceptedEventIds: accepted as string[] };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/**
 * Vérifie jeton + liaison école sans envoyer aucune donnée métier :
 * lot vide, accusé vide attendu. Utilisé par la configuration Direction.
 */
export async function verifyCloudSyncToken(config: {
  endpoint: string;
  schoolToken: string;
  schoolId: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  allowInsecureLoopback?: boolean;
}): Promise<boolean> {
  const sink = createCloudProjectionSink({
    endpoint: config.endpoint,
    schoolToken: config.schoolToken,
    timeoutMs: config.timeoutMs,
    fetcher: config.fetcher,
    allowInsecureLoopback: config.allowInsecureLoopback,
    projection: () => [],
  });
  try {
    const result = await sink.push({ schoolId: config.schoolId, events: [] });
    return result.acceptedEventIds.length === 0;
  } catch {
    return false;
  }
}
