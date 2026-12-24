import type { LocalEvent, LocalEventStore } from "./local-store.ts";

export type ProjectionSink = {
  /**
   * Le serveur distant déduplique par eventId et retourne uniquement les
   * événements acceptés. Il ne peut pas renvoyer d'écritures métier ici :
   * le cloud est une projection lecture seule, jamais une source inverse.
   */
  push: (input: {
    schoolId: string;
    events: LocalEvent[];
  }) => Promise<{ acceptedEventIds: string[] }>;
};

export type SyncResult =
  | { ok: true; sent: number; remaining: number; deadLetter: number }
  | {
      ok: false;
      sent: 0;
      remaining: number;
      deadLetter: number;
      error: "cloud_unavailable" | "invalid_ack" | "sync_in_progress";
    };

export type SyncOptions = {
  limit?: number;
  now?: Date;
  maxAttempts?: number;
  baseDelayMs?: number;
};

const inFlight = new WeakSet<LocalEventStore>();

/**
 * Push idempotent et reprenable : un échec avant accusé laisse les
 * événements en file (backoff, puis dead-letter visible après N tentatives).
 * Un accusé dupliqué, étranger ou mal formé est rejeté en bloc : `sent`
 * n'est jamais mensonger. Aucune sync concurrente sur le même store.
 */
export async function syncPending(
  store: LocalEventStore,
  sink: ProjectionSink,
  options: SyncOptions | number = {}
): Promise<SyncResult> {
  const opts: SyncOptions = typeof options === "number" ? { limit: options } : options;
  const limit = opts.limit ?? 100;
  const now = opts.now ?? new Date();
  if (inFlight.has(store)) {
    return {
      ok: false,
      sent: 0,
      remaining: store.pendingCount(),
      deadLetter: store.deadLetterCount(),
      error: "sync_in_progress",
    };
  }
  inFlight.add(store);
  try {
    const events = store.pending(limit, now);
    if (events.length === 0) {
      return { ok: true, sent: 0, remaining: store.pendingCount(), deadLetter: store.deadLetterCount() };
    }
    const eventIds = events.map((event) => event.eventId);
    const eventIdSet = new Set(eventIds);

    let response: { acceptedEventIds: string[] };
    try {
      response = await sink.push({ schoolId: store.schoolId, events });
    } catch {
      store.recordFailure(eventIds, "cloud_unavailable", {
        now,
        maxAttempts: opts.maxAttempts,
        baseDelayMs: opts.baseDelayMs,
      });
      return {
        ok: false,
        sent: 0,
        remaining: store.pendingCount(),
        deadLetter: store.deadLetterCount(),
        error: "cloud_unavailable",
      };
    }

    const acceptedRaw = response?.acceptedEventIds;
    const accepted =
      Array.isArray(acceptedRaw) &&
      acceptedRaw.every((id) => typeof id === "string" && eventIdSet.has(id)) &&
      new Set(acceptedRaw).size === acceptedRaw.length
        ? acceptedRaw
        : null;
    if (!accepted) {
      store.recordFailure(eventIds, "invalid_ack", {
        now,
        maxAttempts: opts.maxAttempts,
        baseDelayMs: opts.baseDelayMs,
      });
      return {
        ok: false,
        sent: 0,
        remaining: store.pendingCount(),
        deadLetter: store.deadLetterCount(),
        error: "invalid_ack",
      };
    }

    store.acknowledgeAttempt(accepted, eventIds, now);
    const unaccepted = eventIds.filter((id) => !accepted.includes(id));
    if (unaccepted.length > 0) {
      store.recordFailure(unaccepted, "partial_ack", {
        now,
        maxAttempts: opts.maxAttempts,
        baseDelayMs: opts.baseDelayMs,
      });
    }
    return {
      ok: true,
      sent: accepted.length,
      remaining: store.pendingCount(),
      deadLetter: store.deadLetterCount(),
    };
  } finally {
    inFlight.delete(store);
  }
}

/** Vide la file par lots bornés (sync quotidienne du directeur). */
export async function syncAllPending(
  store: LocalEventStore,
  sink: ProjectionSink,
  options: SyncOptions & { maxBatches?: number } = {}
): Promise<{ ok: boolean; sent: number; remaining: number; deadLetter: number; batches: number }> {
  const maxBatches = options.maxBatches ?? 50;
  let sent = 0;
  let batches = 0;
  while (batches < maxBatches) {
    const result = await syncPending(store, sink, options);
    batches += 1;
    if (!result.ok) {
      return { ok: false, sent, remaining: result.remaining, deadLetter: result.deadLetter, batches };
    }
    sent += result.sent;
    if (result.sent === 0 || result.remaining === 0) {
      return { ok: true, sent, remaining: result.remaining, deadLetter: result.deadLetter, batches };
    }
  }
  return {
    ok: store.pendingCount() === 0,
    sent,
    remaining: store.pendingCount(),
    deadLetter: store.deadLetterCount(),
    batches,
  };
}
