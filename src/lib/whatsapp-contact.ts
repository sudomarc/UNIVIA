/**
 * Contact WhatsApp public (#592).
 *
 * Aucun numéro n'est inventé ni codé en dur : le numéro se configure via
 * NEXT_PUBLIC_WHATSAPP_CONTACT (chiffres, indicatif pays inclus). Sans
 * numéro configuré, le bouton ouvre WhatsApp avec le message pré-rempli
 * pour choisir un contact (`wa.me/?text=`). Avec un numéro, il ouvre la
 * conversation directe (`wa.me/<numéro>?text=`). Aucun envoi réel n'est
 * effectué par le code.
 */

const DEFAULT_MESSAGE =
  "Bonjour UNIVIA, je souhaite des informations sur l'essai libre et la licence annuelle (2 000 000 GNF/an) pour mon établissement.";

export function normalizeWhatsAppNumber(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim().replace(/[\s().-]/g, "").replace(/^\+/, "");
  if (!/^\d{8,15}$/.test(cleaned)) return null;
  return cleaned;
}

export function buildWhatsAppMessage(schoolName?: string): string {
  const suffix = schoolName?.trim() ? ` — établissement : ${schoolName.trim()}` : "";
  return `${DEFAULT_MESSAGE}${suffix}`;
}

export function buildWhatsAppUrl(
  message: string = DEFAULT_MESSAGE,
  phoneNumber: string | null | undefined = process.env.NEXT_PUBLIC_WHATSAPP_CONTACT
): string {
  const number = normalizeWhatsAppNumber(phoneNumber);
  const text = encodeURIComponent(message.trim() || DEFAULT_MESSAGE);
  return number ? `https://wa.me/${number}?text=${text}` : `https://wa.me/?text=${text}`;
}

export function whatsAppContactConfigured(
  phoneNumber: string | null | undefined = process.env.NEXT_PUBLIC_WHATSAPP_CONTACT
): boolean {
  return normalizeWhatsAppNumber(phoneNumber) !== null;
}
