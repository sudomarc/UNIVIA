/**
 * Délai de pièces complémentaires et déduplication des notifications
 * candidat (#320).
 *
 * La déduplication est appliquée en base par le trigger de transition
 * (clé `application:{id}:status:{statut}`, index unique) ; ce module
 * expose le même format pour les tests et l'outbox, plus les règles du
 * délai : date ISO valide, pas dans le passé au moment de la demande,
 * état calculé par rapport au jour courant. Aucune sanction automatique
 * en cas de dépassement : l'état est signalé, la décision reste humaine.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Délai acceptable pour une demande de pièces : aujourd'hui ou futur. */
export function validateAdditionalDocsDeadline(
  value: unknown,
  todayIso: string
): { ok: true; deadline: string } | { ok: false; error: string } {
  if (!isIsoDate(value)) return { ok: false, error: "delai_pieces_invalide" };
  if (value < todayIso) return { ok: false, error: "delai_pieces_passe" };
  return { ok: true, deadline: value };
}

export type DeadlineState = "aucun" | "en_cours" | "proche" | "depasse";

/** État du délai : proche = 3 jours ou moins, dépassé = avant aujourd'hui. */
export function additionalDocsDeadlineState(
  deadline: string | null | undefined,
  todayIso: string
): DeadlineState {
  if (!deadline || !isIsoDate(deadline)) return "aucun";
  if (deadline < todayIso) return "depasse";
  const days =
    (Date.parse(`${deadline}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) /
    86_400_000;
  return days <= 3 ? "proche" : "en_cours";
}

/** Même format que le trigger base : une notification par statut atteint. */
export function candidateNotificationDedupeKey(
  applicationId: string,
  status: string
): string {
  return `application:${applicationId}:status:${status}`;
}
