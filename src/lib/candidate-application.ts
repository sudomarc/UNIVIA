/**
 * Portail candidat : référence, pièces obligatoires, idempotence (#175).
 *
 * La référence de candidature est non prédictible (aléa cryptographique,
 * jamais horodatage + Math.random). Les pièces obligatoires configurées
 * par l'établissement sont contrôlées avant soumission. Une double
 * soumission renvoie la candidature existante au lieu d'en créer une
 * seconde ou d'échouer.
 */

const REFERENCE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sans caractères ambigus

/** Référence non prédictible : CAND- + 20 caractères (~100 bits d'aléa). */
export function createApplicationReference(
  randomValues: (bytes: Uint8Array) => Uint8Array = (bytes) =>
    globalThis.crypto.getRandomValues(bytes)
): string {
  const bytes = randomValues(new Uint8Array(20));
  let suffix = "";
  for (const byte of bytes) {
    suffix += REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length];
  }
  return `CAND-${suffix}`;
}

export function isApplicationReference(value: unknown): value is string {
  return typeof value === "string" && /^CAND-[A-HJ-KM-NP-Z2-9]{20}$/.test(value);
}

function normalizeDocumentCode(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "_");
}

/** Codes de pièces obligatoires tels que configurés par l'établissement. */
export function requiredDocumentCodes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const codes: string[] = [];
  for (const item of value) {
    const record = item && typeof item === "object" ? (item as Record<string, unknown>) : null;
    const candidate =
      typeof item === "string" ? item : record?.code ?? record?.type ?? record?.id ?? record?.label;
    if (typeof candidate === "string" && candidate.trim()) {
      const code = candidate.trim();
      if (!codes.some((existing) => normalizeDocumentCode(existing) === normalizeDocumentCode(code))) {
        codes.push(code);
      }
    }
  }
  return codes;
}

/** Pièces obligatoires encore manquantes avant soumission. */
export function missingRequiredDocuments(
  requiredDocuments: unknown,
  providedDocumentTypes: readonly string[]
): string[] {
  const provided = new Set(providedDocumentTypes.map(normalizeDocumentCode));
  return requiredDocumentCodes(requiredDocuments).filter(
    (code) => !provided.has(normalizeDocumentCode(code))
  );
}

/** Statuts pour lesquels une resoumission est un simple renvoi idempotent. */
export function isIdempotentResubmission(status: string): boolean {
  return status === "submitted" || status === "under_review";
}
