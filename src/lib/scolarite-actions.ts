/**
 * Scolarité qui traite (#535) : file unique de demandes routées vers
 * le registrar (attestations, certificats, justificatifs, options,
 * rendez-vous, signalements enseignants), triée par ancienneté avec
 * priorité aux justificatifs d'absence et contestations de notes.
 */
import type { ActionRequestRow } from "./action-requests.ts";

const PRIORITY: Record<string, number> = {
  absence_justification: 0,
  grade_contestation: 1,
  student_alert: 1,
  attestation: 2,
  certificate: 2,
  appointment: 3,
  option_enrollment: 3,
  room_change: 3,
  schedule_change: 3,
};

export function sortScolariteQueue<
  T extends Pick<ActionRequestRow, "handler_role" | "status" | "type"> & { created_at?: string },
>(requests: readonly T[]): T[] {
  return requests
    .filter((r) => r.handler_role === "registrar" && (r.status === "pending" || r.status === "in_review"))
    .slice()
    .sort((a, b) => {
      const byPriority = (PRIORITY[a.type] ?? 4) - (PRIORITY[b.type] ?? 4);
      if (byPriority !== 0) return byPriority;
      return (a.created_at ?? "").localeCompare(b.created_at ?? "");
    });
}

export function scolariteQueueSummary<
  T extends Pick<ActionRequestRow, "handler_role" | "status" | "type"> & { created_at?: string },
>(requests: readonly T[]) {
  const queue = sortScolariteQueue(requests);
  const byType: Record<string, number> = {};
  for (const request of queue) byType[request.type] = (byType[request.type] ?? 0) + 1;
  return { total: queue.length, byType, next: queue[0] ?? null };
}
