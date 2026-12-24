import type { LocalEvent, LocalEventStore } from "./local-store.ts";

export type ProjectionSink = {
  /**
   * Le serveur distant doit dédupliquer par eventId et retourner uniquement
   * les événements acceptés. Il ne peut pas renvoyer d'écritures métier ici.
   */
  push: (input: { schoolId: string; events: LocalEvent[] }) => Promise<{ acceptedEventIds: string[] }>;
};

export type SyncResult =
  | { ok: true; sent: number; remaining: number }
  | { ok: false; sent: 0; remaining: number; error: "cloud_unavailable" | "invalid_ack" };

/**
 * Un échec avant accusé laisse les événements dans l'outbox. Le prochain
 * passage renvoie donc les mêmes UUID, ce qui rend la reprise sûre si le cloud
 * a reçu la requête juste avant la coupure.
 */
export async function syncPending(
  store: LocalEventStore,
  sink: ProjectionSink,
  limit = 100
): Promise<SyncResult> {
  const events = store.pending(limit);
  if (events.length === 0) return { ok: true, sent: 0, remaining: 0 };
  const eventIds = new Set(events.map((event) => event.eventId));

  let response: { acceptedEventIds: string[] };
  try {
    response = await sink.push({ schoolId: store.schoolId, events });
  } catch {
    store.recordAttempt([...eventIds], "cloud_unavailable");
    return { ok: false, sent: 0, remaining: store.pending(limit).length, error: "cloud_unavailable" };
  }

  const accepted = response.acceptedEventIds.filter((eventId) => eventIds.has(eventId));
  if (accepted.length !== response.acceptedEventIds.length) {
    store.recordAttempt([...eventIds], "invalid_ack");
    return { ok: false, sent: 0, remaining: store.pending(limit).length, error: "invalid_ack" };
  }
  store.recordAttempt([...eventIds]);
  store.acknowledge(accepted);
  return { ok: true, sent: accepted.length, remaining: store.pending(limit).length };
}
