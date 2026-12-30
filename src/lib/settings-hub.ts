import type { SchoolLocalizationSettings } from "./localization";

/**
 * Contrat partagé du hub Paramètres (validé par Patrick le 2026-12-30).
 *
 * Module pur (aucun accès serveur) : importable par le frontend comme par
 * les routes API. La licence est en LECTURE SEULE dans le hub — aucun
 * helper ici ne permet de la modifier ; l'activation/renouvellement reste
 * côté plateforme (Carbone admin).
 */

export type { SchoolLocalizationSettings };

/** Grâce licence UNIVIA : 30 jours après expiration, puis lecture seule. */
export const LICENCE_GRACE_DAYS = 30;

/** Sync/sauvegarde attendues chaque jour : « ok » jusqu'à 48 h d'ancienneté. */
export const FRESHNESS_OK_MAX_AGE_MS = 48 * 60 * 60 * 1000;

export type SettingsHubSchool = {
  id: string;
  name: string;
  slug: string;
  contact_email: string | null;
  phone: string | null;
  address: string | null;
  website: string | null;
  logo_url: string | null;
};

export type SettingsHubAcademicYear = {
  id: string;
  label: string;
  starts_on: string | null;
  ends_on: string | null;
};

export type SettingsHubAcademicPeriod = {
  id: string;
  label: string;
  starts_on: string | null;
  ends_on: string | null;
  is_active: boolean;
};

export type LicenceState = "active" | "grace" | "expired" | "none" | "unknown";

export type SettingsHubLicenceStatus = {
  state: LicenceState;
  /**
   * Jours restants avant expiration, arrondis au supérieur.
   * Négatif une fois l'échéance passée (grâce ou expirée) ; null si
   * aucune licence ou date illisible.
   */
  daysRemaining: number | null;
  expiresAt: string | null;
  graceDays: number;
  planName: string | null;
};

export type FreshnessState = "ok" | "stale" | "never" | "unknown";

export type SettingsHubSyncStatus = {
  state: FreshnessState;
  lastSyncAt: string | null;
};

export type SettingsHubBackupStatus = {
  state: FreshnessState;
  lastBackupAt: string | null;
};

export type SettingsHubAuditEntry = {
  id: string;
  action: string;
  created_at: string;
  actor_email?: string;
  /** Colonnes de synthèse supplémentaires renvoyées par l'API (optionnelles). */
  actor_role?: string | null;
  entity_table?: string | null;
};

export type SettingsHubData = {
  school: SettingsHubSchool;
  localization: SchoolLocalizationSettings;
  academic: {
    currentYear: SettingsHubAcademicYear | null;
    years: SettingsHubAcademicYear[];
    periods: SettingsHubAcademicPeriod[];
  };
  status: {
    licence: SettingsHubLicenceStatus;
    sync: SettingsHubSyncStatus;
    backup: SettingsHubBackupStatus;
  };
  /** Rempli uniquement pour director/admin ; tableau vide pour les autres rôles staff. */
  audit: SettingsHubAuditEntry[];
};

/** Rôles staff pouvant consulter le hub (élèves/parents : lecture seule hors hub). */
export const SETTINGS_HUB_STAFF_ROLES = [
  "director",
  "admin",
  "accountant",
  "registrar",
  "teacher",
  "admissions",
  "attendance_agent",
] as const;

/** Seuls director/admin modifient l'établissement et voient le journal d'audit. */
export function canManageSettings(role: unknown): boolean {
  return role === "director" || role === "admin";
}

const DAY_MS = 24 * 60 * 60 * 1000;

function parseInstant(value: string | null | undefined): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

/**
 * État de licence à partir de la date d'expiration.
 * - pas de date → "none" (aucune licence connue, pas une erreur) ;
 * - date illisible → "unknown" (on ne devine pas) ;
 * - avant échéance → "active" ; dans la grâce → "grace" ; après → "expired".
 */
export function licenceStatus(
  expiresAt: string | null | undefined,
  graceDays: number = LICENCE_GRACE_DAYS,
  now: Date = new Date()
): Omit<SettingsHubLicenceStatus, "planName"> {
  const safeGraceDays =
    Number.isFinite(graceDays) && graceDays >= 0 ? Math.floor(graceDays) : LICENCE_GRACE_DAYS;
  if (!expiresAt) {
    return { state: "none", daysRemaining: null, expiresAt: null, graceDays: safeGraceDays };
  }
  const expiresMs = parseInstant(expiresAt);
  if (expiresMs === null) {
    return { state: "unknown", daysRemaining: null, expiresAt, graceDays: safeGraceDays };
  }
  const nowMs = now.getTime();
  const daysRemaining = Math.ceil((expiresMs - nowMs) / DAY_MS);
  const state: LicenceState =
    nowMs <= expiresMs
      ? "active"
      : nowMs <= expiresMs + safeGraceDays * DAY_MS
        ? "grace"
        : "expired";
  return { state, daysRemaining, expiresAt, graceDays: safeGraceDays };
}

/**
 * Fraîcheur d'un événement quotidien (sync, sauvegarde).
 * - jamais eu lieu (null) → "never" ; date illisible → "unknown" ;
 * - ≤ 48 h → "ok" ; au-delà → "stale".
 */
export function freshnessStatus(
  lastAt: string | null | undefined,
  now: Date = new Date()
): { state: FreshnessState; lastAt: string | null } {
  if (!lastAt) return { state: "never", lastAt: null };
  const lastMs = parseInstant(lastAt);
  if (lastMs === null) return { state: "unknown", lastAt };
  const ageMs = now.getTime() - lastMs;
  return { state: ageMs <= FRESHNESS_OK_MAX_AGE_MS ? "ok" : "stale", lastAt };
}

export type SchoolProfileInput = {
  name: string;
  contact_email: string | null;
  phone: string | null;
  address: string | null;
  website: string | null;
  logo_url: string | null;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[+0-9][0-9\s().-]{5,30}$/;

function optionalText(value: unknown, maxLength: number): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length > maxLength) return undefined;
  return trimmed === "" ? null : trimmed;
}

function optionalHttpUrl(value: unknown, maxLength: number): string | null | undefined {
  const text = optionalText(value, maxLength);
  if (text === undefined || text === null) return text;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

/**
 * Valide le corps de PATCH /settings/profile. Tous les champs sont
 * optionnels sauf `name` quand il est fourni ; une chaîne vide efface le
 * champ (null). Retourne null si le corps est invalide.
 */
export function validateSchoolProfileInput(
  body: unknown
): Partial<SchoolProfileInput> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const value = body as Record<string, unknown>;
  const patch: Partial<SchoolProfileInput> = {};

  if (value.name !== undefined) {
    if (typeof value.name !== "string") return null;
    const name = value.name.trim();
    // Même contrainte que la table schools : 2 à 160 caractères.
    if (name.length < 2 || name.length > 160) return null;
    patch.name = name;
  }

  const contactEmail = optionalText(value.contact_email, 254);
  if (value.contact_email !== undefined) {
    if (contactEmail === undefined) return null;
    if (contactEmail !== null && !EMAIL_PATTERN.test(contactEmail)) return null;
    patch.contact_email = contactEmail;
  }

  const phone = optionalText(value.phone, 32);
  if (value.phone !== undefined) {
    if (phone === undefined) return null;
    if (phone !== null && !PHONE_PATTERN.test(phone)) return null;
    patch.phone = phone;
  }

  const address = optionalText(value.address, 300);
  if (value.address !== undefined) {
    if (address === undefined) return null;
    patch.address = address;
  }

  const website = optionalHttpUrl(value.website, 300);
  if (value.website !== undefined) {
    if (website === undefined) return null;
    patch.website = website;
  }

  const logoUrl = optionalHttpUrl(value.logo_url, 500);
  if (value.logo_url !== undefined) {
    if (logoUrl === undefined) return null;
    patch.logo_url = logoUrl;
  }

  return patch;
}
