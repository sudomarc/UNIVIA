/**
 * Point d'entrée commercial « Demander une démo » (issue #416).
 *
 * Aucune coordonnée de contact n'est codée en dur : l'adresse qui reçoit les
 * demandes se configure via la variable d'environnement publique
 * NEXT_PUBLIC_DEMO_CONTACT_EMAIL (voir .env.example). Tant qu'elle n'est pas
 * définie, le formulaire compose le message et propose de le copier, au lieu
 * d'envoyer la demande vers une adresse inventée.
 *
 * L'accès direct à process.env.NEXT_PUBLIC_* permet à Next.js d'intégrer la
 * valeur au code client à la compilation.
 */

export const DEMO_SECTION_ID = "contact";
export const DEMO_REQUEST_HREF = `#${DEMO_SECTION_ID}`;

const rawContactEmail = process.env.NEXT_PUBLIC_DEMO_CONTACT_EMAIL?.trim() ?? "";

/** Contrôle de cohérence minimal de la configuration, pas une validation d'inscription. */
function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export const DEMO_CONTACT_EMAIL: string | null = looksLikeEmail(rawContactEmail)
  ? rawContactEmail
  : null;

export interface DemoRequestFields {
  establishment: string;
  name: string;
  contact: string;
  message: string;
}

export function buildDemoRequestText(fields: DemoRequestFields): string {
  const lines = [
    "Bonjour,",
    "",
    "Je souhaite demander une démonstration d'UNIVIA pour mon établissement.",
    "",
    `Établissement : ${fields.establishment.trim()}`,
    `Nom : ${fields.name.trim()}`,
    `Contact : ${fields.contact.trim()}`,
  ];
  const message = fields.message.trim();
  if (message) {
    lines.push("", "Message :", message);
  }
  lines.push("", "Merci.");
  return lines.join("\n");
}

/**
 * Lien mailto pré-rempli vers l'adresse configurée, ou null si aucune
 * adresse de contact n'est configurée.
 */
export function buildDemoMailto(
  fields: DemoRequestFields,
  contactEmail: string | null = DEMO_CONTACT_EMAIL
): string | null {
  if (!contactEmail || !looksLikeEmail(contactEmail)) return null;
  const subject = `Demande de démo UNIVIA — ${fields.establishment.trim() || "établissement"}`;
  const body = buildDemoRequestText(fields);
  return `mailto:${contactEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
