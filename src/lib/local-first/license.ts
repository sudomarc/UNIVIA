/**
 * Licence annuelle local-first signée Ed25519 (#595, décision #208).
 *
 * La licence est liée à UNE école, valable un an, avec postes
 * illimités. Garanties produit :
 * - vérification cryptographique Ed25519 de la charge utile ;
 * - 30 jours de grâce après expiration, puis passage en lecture
 *   seule — JAMAIS de blocage ni de suppression des données de
 *   l'école : consultation et export restent toujours possibles ;
 * - la licence ne connaît rien aux rôles utilisateurs : entitlements
 *   et permissions restent deux contrôles indépendants.
 *
 * La clé privée de signature n'appartient pas au produit livré : seul
 * le vérificateur (clé publique) embarque ici. La signature de test
 * est générée par les tests eux-mêmes.
 */
import { createPublicKey, verify, type KeyObject } from "node:crypto";

export const LICENSE_GRACE_DAYS = 30;
export const LICENSE_VERSION = 1;
/** Aucune limite de postes dans l'établissement (décision #208). */
export const LICENSE_WORKSTATIONS = "unlimited" as const;

export type LicenseState = "valid" | "grace" | "read_only";

export type LocalFirstLicensePayload = {
  license_version: number;
  school_id: string;
  school_slug: string;
  issued_at: string;
  expires_at: string;
  grace_days: number;
  workstations: typeof LICENSE_WORKSTATIONS;
};

export type LicenseCapabilities = {
  state: LicenseState;
  can_write: boolean;
  can_read: boolean;
  can_export: boolean;
  can_sync_to_cloud: boolean;
  days_remaining: number;
  never_blocks_school_data: true;
};

export type LicenseVerificationFailure =
  | "malformed_payload"
  | "bad_signature"
  | "unsupported_version"
  | "unknown_school"
  | "grace_conflict";

/**
 * Vérifie la signature Ed25519 et la cohérence de la charge utile.
 * Aucune vérification en ligne : la licence s'évalue hors connexion.
 */
export function verifyLocalFirstLicense(
  payloadJson: string,
  signatureBase64: string,
  publicKey: string | KeyObject
): { ok: true; license: LocalFirstLicensePayload } | { ok: false; reason: LicenseVerificationFailure } {
  let payload: unknown;
  try {
    payload = JSON.parse(payloadJson) as unknown;
  } catch {
    return { ok: false, reason: "malformed_payload" };
  }
  const license = payload as Partial<LocalFirstLicensePayload> | null;
  if (
    !license ||
    typeof license !== "object" ||
    typeof license.school_id !== "string" ||
    license.school_id.length === 0 ||
    typeof license.school_slug !== "string" ||
    typeof license.issued_at !== "string" ||
    typeof license.expires_at !== "string" ||
    license.grace_days !== LICENSE_GRACE_DAYS ||
    license.workstations !== LICENSE_WORKSTATIONS
  ) {
    return { ok: false, reason: "malformed_payload" };
  }
  if (license.license_version !== LICENSE_VERSION) {
    return { ok: false, reason: "unsupported_version" };
  }
  const issued = new Date(license.issued_at).getTime();
  const expires = new Date(license.expires_at).getTime();
  if (!Number.isFinite(issued) || !Number.isFinite(expires) || expires <= issued) {
    return { ok: false, reason: "malformed_payload" };
  }
  const signature = Buffer.from(signatureBase64, "base64");
  if (signature.length === 0) return { ok: false, reason: "bad_signature" };
  const key =
    typeof publicKey === "string"
      ? createPublicKey({ key: Buffer.from(publicKey, "base64"), format: "der", type: "spki" })
      : publicKey;
  const verified = verify(null, Buffer.from(payloadJson, "utf8"), key, signature);
  if (!verified) return { ok: false, reason: "bad_signature" };
  return { ok: true, license: license as LocalFirstLicensePayload };
}

/**
 * Évalue la licence à une date donnée : valide, grâce (30 j), puis
 * lecture seule. La lecture et l'export ne sont JAMAIS retirés.
 */
export function evaluateLocalFirstLicense(
  license: LocalFirstLicensePayload,
  input: { schoolId: string; now?: Date }
): { ok: true; capabilities: LicenseCapabilities } | { ok: false; reason: LicenseVerificationFailure } {
  if (license.school_id !== input.schoolId) {
    return { ok: false, reason: "unknown_school" };
  }
  const now = input.now ?? new Date();
  const expires = new Date(license.expires_at).getTime();
  const graceEnd = expires + license.grace_days * 24 * 60 * 60 * 1000;
  const at = now.getTime();
  const state: LicenseState =
    at <= expires ? "valid" : at <= graceEnd ? "grace" : "read_only";
  const daysRemaining = Math.max(
    0,
    Math.ceil(((state === "valid" ? expires : graceEnd) - at) / (24 * 60 * 60 * 1000))
  );
  return {
    ok: true,
    capabilities: {
      state,
      can_write: state !== "read_only",
      can_read: true,
      can_export: true,
      // La synchronisation vers le cloud reste possible même en
      // lecture seule : le nuage reflète l'école, jamais l'inverse.
      can_sync_to_cloud: true,
      days_remaining: state === "valid" ? daysRemaining : daysRemaining,
      never_blocks_school_data: true,
    },
  };
}
