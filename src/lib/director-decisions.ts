/**
 * Direction qui décide (#534) : file de décisions, annonces école,
 * relances. La Direction tranche depuis sa boîte d'actions (#533)
 * au lieu de regarder des KPI ; ce module porte les règles pures.
 */
import type { SchoolRole } from "./school-permissions.ts";
import type { ActionRequestRow } from "./action-requests.ts";

export function canPublishAnnouncement(role: SchoolRole): boolean {
  return role === "director" || role === "admin";
}

export type AnnouncementInput = {
  title: string;
  body: string;
  audience: "school" | "students" | "teachers" | "staff";
};

export function checkAnnouncementInput(
  body: Record<string, unknown>
): { ok: true; input: AnnouncementInput } | { ok: false; error: string } {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (title.length < 3 || title.length > 160) return { ok: false, error: "titre_invalide" };
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (text.length < 3 || text.length > 2000) return { ok: false, error: "texte_invalide" };
  const audiences = ["school", "students", "teachers", "staff"] as const;
  const audience = audiences.includes(body.audience as never)
    ? (body.audience as AnnouncementInput["audience"])
    : null;
  if (!audience) return { ok: false, error: "audience_invalide" };
  return { ok: true, input: { title, body: text, audience } };
}

export type DirectorQueueSummary = {
  pending: number;
  inReview: number;
  totalAmountGnf: number;
  byType: Record<string, number>;
  oldestCreatedAt: string | null;
};

/** Résumé de la file Direction : combien, pour quel montant, depuis quand. */
export function summarizeDirectorQueue(
  requests: readonly (Pick<ActionRequestRow, "handler_role" | "status" | "type"> & {
    amount_gnf?: number | null;
    created_at?: string;
  })[]
): DirectorQueueSummary {
  const queue = requests.filter(
    (r) => r.handler_role === "director" && (r.status === "pending" || r.status === "in_review")
  );
  const byType: Record<string, number> = {};
  let totalAmountGnf = 0;
  let oldestCreatedAt: string | null = null;
  for (const request of queue) {
    byType[request.type] = (byType[request.type] ?? 0) + 1;
    totalAmountGnf += Number(request.amount_gnf ?? 0);
    if (request.created_at && (!oldestCreatedAt || request.created_at < oldestCreatedAt)) {
      oldestCreatedAt = request.created_at;
    }
  }
  return {
    pending: queue.filter((r) => r.status === "pending").length,
    inReview: queue.filter((r) => r.status === "in_review").length,
    totalAmountGnf,
    byType,
    oldestCreatedAt,
  };
}
