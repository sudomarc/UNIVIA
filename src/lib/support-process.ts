export type SupportCategory =
  | "technique"
  | "produit"
  | "securite"
  | "donnees_personnelles"
  | "finance";

export type SupportPriority = "P0" | "P1" | "P2" | "P3";
export type TicketStatus =
  | "nouveau"
  | "triage"
  | "affecte"
  | "en_cours"
  | "attente_client"
  | "resolu"
  | "ferme"
  | "annule";
export type IncidentStatus =
  | "detecte"
  | "confirme"
  | "contenu"
  | "en_recuperation"
  | "resolu"
  | "cloture";

export type TicketTransition =
  | { from: "nouveau"; to: "triage" | "annule" }
  | { from: "triage"; to: "affecte" | "annule" }
  | { from: "affecte"; to: "en_cours" | "attente_client" | "annule" }
  | { from: "en_cours"; to: "attente_client" | "resolu" | "annule" }
  | { from: "attente_client"; to: "en_cours" | "resolu" | "annule" }
  | { from: "resolu"; to: "ferme" | "en_cours" }
  | { from: "ferme"; to: "en_cours" }
  | { from: "annule"; to: never };

export const SUPPORT_CATEGORIES: readonly SupportCategory[] = [
  "technique",
  "produit",
  "securite",
  "donnees_personnelles",
  "finance",
];

export const TICKET_STATUSES: readonly TicketStatus[] = [
  "nouveau",
  "triage",
  "affecte",
  "en_cours",
  "attente_client",
  "resolu",
  "ferme",
  "annule",
];

export const INCIDENT_STATUSES: readonly IncidentStatus[] = [
  "detecte",
  "confirme",
  "contenu",
  "en_recuperation",
  "resolu",
  "cloture",
];

export function isSupportCategory(value: unknown): value is SupportCategory {
  return typeof value === "string" &&
    (SUPPORT_CATEGORIES as readonly string[]).includes(value);
}

export function isSupportPriority(value: unknown): value is SupportPriority {
  return typeof value === "string" &&
    ["P0", "P1", "P2", "P3"].includes(value);
}

export function canTransitionTicket(from: TicketStatus, to: TicketStatus): boolean {
  if (from === "nouveau") return to === "triage" || to === "annule";
  if (from === "triage") return to === "affecte" || to === "annule";
  if (from === "affecte") {
    return to === "en_cours" || to === "attente_client" || to === "annule";
  }
  if (from === "en_cours") {
    return to === "attente_client" || to === "resolu" || to === "annule";
  }
  if (from === "attente_client") {
    return to === "en_cours" || to === "resolu" || to === "annule";
  }
  if (from === "resolu") return to === "ferme" || to === "en_cours";
  if (from === "ferme") return to === "en_cours";
  return false;
}

export function canTransitionIncident(from: IncidentStatus, to: IncidentStatus): boolean {
  if (from === "detecte") return to === "confirme";
  if (from === "confirme") return to === "contenu";
  if (from === "contenu") return to === "en_recuperation";
  if (from === "en_recuperation") return to === "resolu";
  if (from === "resolu") return to === "cloture";
  return false;
}

export function createSupportReference(category: SupportCategory, now = new Date(), random = Math.random): string {
  const year = now.getUTCFullYear();
  const bucket = Math.floor(random() * 0xffff).toString(16).padStart(4, "0").toUpperCase();
  const prefix = {
    technique: "TEC",
    produit: "PRO",
    securite: "SEC",
    donnees_personnelles: "DPO",
    finance: "FIN",
  }[category];
  return `${prefix}-${year}-${bucket}`;
}
