/**
 * Lien parent/tuteur sans compte — WhatsApp/SMS (#591).
 *
 * Décision du 2026-12-23 : le parent consulte via un lien personnel
 * envoyé par WhatsApp/SMS, sans créer de compte, sans membership
 * scolaire, strictement en lecture seule et uniquement pour SON enfant
 * dans SON établissement.
 *
 * Garanties (fail-closed) :
 * - double activation : variable d'environnement serveur ET colonne
 *   `schools.guardian_link_portal_enabled` (désactivée par défaut) ;
 * - le token n'est jamais stocké en clair : seul son haché SHA-256
 *   l'est ; le token complet n'apparaît qu'une fois, dans la réponse
 *   de création, pour être partagé par WhatsApp/SMS ;
 * - expiration obligatoire, révocation traçable (par, motif, date) ;
 * - consentement et association validés par l'établissement à la
 *   création : aucun auto-rattachement n'est possible côté parent ;
 * - un lien est lié à UN étudiant de UNE école : plusieurs enfants =
 *   plusieurs liens ; aucun croisement de tenant ;
 * - consultation seulement : aucune écriture, aucune demande, aucun
 *   paiement depuis ce parcours (voir guardian-actions.ts).
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const GUARDIAN_LINK_ENV_VAR = "UNIVIA_GUARDIAN_LINK_PORTAL_ENABLED";
export const GUARDIAN_LINK_DEFAULT_TTL_DAYS = 90;
export const GUARDIAN_LINK_MAX_TTL_DAYS = 365;
export const GUARDIAN_LINK_TOKEN_BYTES = 32;
/** Longueur d'un token base64url de 32 octets, sans padding. */
export const GUARDIAN_LINK_TOKEN_LENGTH = 43;

export type GuardianMagicLinkStatus = "active" | "revoked";

export type GuardianMagicLinkRecord = {
  id: string;
  school_id: string;
  student_id: string;
  token_hash: string;
  token_preview: string;
  status: GuardianMagicLinkStatus;
  allowed_scopes: readonly string[];
  consent_status: string;
  validated_by: string | null;
  expires_at: string;
  revoked_at: string | null;
};

export type GuardianLinkRedeemFailure =
  | "portal_disabled"
  | "unknown_token"
  | "token_mismatch"
  | "expired"
  | "revoked"
  | "consent_missing"
  | "not_validated"
  | "tenant_mismatch";

/** Activation double : environnement serveur ET établissement, désactivée par défaut. */
export function guardianLinkPortalEnabled(
  env: Record<string, string | undefined> = process.env,
  schoolEnabled: boolean | null | undefined = false
): boolean {
  return env[GUARDIAN_LINK_ENV_VAR] === "true" && schoolEnabled === true;
}

/** Token aléatoire base64url + haché SHA-256 + aperçu court (sans le token). */
export function generateGuardianMagicLinkToken(): {
  token: string;
  tokenHash: string;
  tokenPreview: string;
} {
  const token = randomBytes(GUARDIAN_LINK_TOKEN_BYTES).toString("base64url");
  return {
    token,
    tokenHash: hashGuardianMagicLinkToken(token),
    tokenPreview: previewGuardianMagicLinkToken(token),
  };
}

export function hashGuardianMagicLinkToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Aperçu court destiné au support, dérivé du haché : ne révèle pas le token. */
export function previewGuardianMagicLinkToken(token: string): string {
  return hashGuardianMagicLinkToken(token).slice(0, 10);
}

export function isGuardianLinkTokenShape(token: unknown): token is string {
  return (
    typeof token === "string" &&
    token.length === GUARDIAN_LINK_TOKEN_LENGTH &&
    /^[A-Za-z0-9_-]+$/.test(token)
  );
}

/** Comparaison à temps constant du haché présenté avec le haché stocké. */
export function guardianLinkTokenHashMatches(
  presentedTokenHash: string,
  storedTokenHash: string
): boolean {
  const a = Buffer.from(presentedTokenHash, "utf8");
  const b = Buffer.from(storedTokenHash, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function computeGuardianLinkExpiry(now: Date, ttlDays?: number): string {
  const days =
    typeof ttlDays === "number" && Number.isFinite(ttlDays)
      ? Math.min(Math.max(Math.floor(ttlDays), 1), GUARDIAN_LINK_MAX_TTL_DAYS)
      : GUARDIAN_LINK_DEFAULT_TTL_DAYS;
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Rédemption fail-closed : chaque condition est explicite, le moindre
 * doute refuse. Les motifs précis servent aux journaux et aux tests ;
 * l'API parent renvoie toujours une erreur générique.
 */
export function redeemGuardianMagicLink(
  record: GuardianMagicLinkRecord | null,
  input: {
    presentedTokenHash: string;
    schoolId: string;
    studentId: string;
    now?: Date;
  },
  options: { portalEnabled: boolean }
): { ok: true; record: GuardianMagicLinkRecord } | { ok: false; reason: GuardianLinkRedeemFailure } {
  if (!options.portalEnabled) return { ok: false, reason: "portal_disabled" };
  if (!record) return { ok: false, reason: "unknown_token" };
  if (!guardianLinkTokenHashMatches(input.presentedTokenHash, record.token_hash)) {
    return { ok: false, reason: "token_mismatch" };
  }
  const now = input.now ?? new Date();
  if (new Date(record.expires_at).getTime() <= now.getTime()) {
    return { ok: false, reason: "expired" };
  }
  if (record.status === "revoked" || record.revoked_at !== null) {
    return { ok: false, reason: "revoked" };
  }
  if (record.consent_status !== "granted") {
    return { ok: false, reason: "consent_missing" };
  }
  if (record.validated_by === null) {
    return { ok: false, reason: "not_validated" };
  }
  if (record.school_id !== input.schoolId) {
    return { ok: false, reason: "tenant_mismatch" };
  }
  if (record.student_id !== input.studentId) {
    return { ok: false, reason: "tenant_mismatch" };
  }
  return { ok: true, record };
}

/** URL de partage assainie : https public ou localhost pour les tests. */
export function sanitizeGuardianShareOrigin(origin: unknown): string | null {
  if (typeof origin !== "string") return null;
  try {
    const url = new URL(origin.trim());
    if (url.protocol === "https:") return url.origin;
    if (
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "0.0.0.0"].includes(url.hostname)
    ) {
      return url.origin;
    }
    return null;
  } catch {
    return null;
  }
}

export function buildGuardianShareUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/parent/lien?t=${encodeURIComponent(token)}`;
}

/** Message WhatsApp/SMS prêt à copier : aucun envoi réel n'est effectué par le code. */
export function buildGuardianShareMessage(input: {
  schoolName: string;
  studentName: string;
  shareUrl: string;
  expiresAt: string;
}): string {
  const expiry = new Date(input.expiresAt);
  const expiryLabel = Number.isFinite(expiry.getTime())
    ? expiry.toLocaleDateString("fr-FR")
    : input.expiresAt;
  return [
    `${input.schoolName} — consultation parent UNIVIA`,
    `Lien personnel pour suivre ${input.studentName} (présences et résultats publiés) :`,
    input.shareUrl,
    `Valable jusqu'au ${expiryLabel}.`,
    "Ce lien est strictement personnel et confidentiel : ne le partagez pas.",
    "Consultation seule : aucune demande ni paiement depuis le web.",
  ].join("\n");
}

/** Numéro masqué pour le suivi : seuls les 3 derniers chiffres restent visibles. */
export function maskGuardianPhone(phone: string | null | undefined): string | null {
  if (typeof phone !== "string") return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return null;
  return `•••••${digits.slice(-3)}`;
}
