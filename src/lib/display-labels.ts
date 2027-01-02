/**
 * Libellés d'affichage en français pour les codes techniques stockés en
 * base ou renvoyés par les API. Règle : jamais de code brut (snake_case,
 * statut anglais) en face de l'utilisateur ; tout code inconnu retombe
 * sur un libellé générique honnête plutôt que d'exposer la valeur brute.
 */

const SUPPORT_STATUS_LABEL: Record<string, string> = {
  nouveau: "Nouveau",
  triage: "En triage",
  affecte: "Affecté",
  en_cours: "En cours",
  attente_client: "En attente de votre réponse",
  resolu: "Résolu",
  ferme: "Fermé",
  annule: "Annulé",
};

const INCIDENT_STATUS_LABEL: Record<string, string> = {
  detecte: "Détecté",
  confirme: "Confirmé",
  contenu: "Contenu",
  en_recuperation: "En récupération",
  resolu: "Résolu",
  cloture: "Clôturé",
};

const SUPPORT_CATEGORY_LABEL: Record<string, string> = {
  technique: "Technique",
  produit: "Produit",
  securite: "Sécurité",
  donnees_personnelles: "Données personnelles",
  finance: "Finance",
};

const ATTENDANCE_STATUS_LABEL: Record<string, string> = {
  present: "Présent",
  absent: "Absent",
  retard: "En retard",
  pending: "En attente",
  "non-pointe": "Non pointé",
};

const ATTENDANCE_SOURCE_LABEL: Record<string, string> = {
  qr: "Scan QR",
  scan: "Scan QR",
  manual: "Saisie manuelle",
  manuel: "Saisie manuelle",
  import: "Import",
};

const PAYMENT_VALIDATION_LABEL: Record<string, string> = {
  validated: "Validé",
  pending: "En attente de validation",
  rejected: "Rejeté",
  legacy: "Enregistré",
};

function labelFrom(map: Record<string, string>, code: string | null | undefined, fallback: string): string {
  if (!code) return fallback;
  return map[code] ?? fallback;
}

export function supportStatusLabel(code: string | null | undefined): string {
  return labelFrom(SUPPORT_STATUS_LABEL, code, "Statut inconnu");
}

export function incidentStatusLabel(code: string | null | undefined): string {
  return labelFrom(INCIDENT_STATUS_LABEL, code, "Statut inconnu");
}

export function supportCategoryLabel(code: string | null | undefined): string {
  return labelFrom(SUPPORT_CATEGORY_LABEL, code, "Autre");
}

export function attendanceStatusLabel(code: string | null | undefined): string {
  return labelFrom(ATTENDANCE_STATUS_LABEL, code, "Statut inconnu");
}

export function attendanceSourceLabel(code: string | null | undefined): string {
  return labelFrom(ATTENDANCE_SOURCE_LABEL, code, "Autre source");
}

export function paymentValidationLabel(code: string | null | undefined): string {
  return labelFrom(PAYMENT_VALIDATION_LABEL, code, "—");
}

/**
 * Message d'erreur affichable : si le code est connu de la table fournie
 * on affiche son libellé, sinon un repli générique. Un code snake_case
 * inconnu n'est jamais montré tel quel.
 */
export function apiErrorLabel(
  code: string | null | undefined,
  labels: Record<string, string>,
  fallback: string
): string {
  if (code && labels[code]) return labels[code];
  return fallback;
}

/** Date ISO (jour ou horodatage) → format français, « — » si illisible. */
export function formatFrDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? `${value}T12:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Conakry",
  }).format(date);
}

/** Mois ISO « 2027-01 » → « janvier 2027 », « — » si illisible. */
export function formatFrMonth(value: string | null | undefined): string {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) return "—";
  const date = new Date(`${value}-15T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    month: "long",
    year: "numeric",
    timeZone: "Africa/Conakry",
  }).format(date);
}

/** Recherche insensible aux accents et à la casse (réglages, listes). */
export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr")
    .trim();
}
