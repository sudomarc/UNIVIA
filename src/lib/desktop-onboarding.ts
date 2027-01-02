/**
 * Contrat partagé du premier démarrage desktop.
 *
 * Ce module ne connaît ni Supabase ni Tauri. Il contient uniquement les règles
 * qui doivent rester identiques dans le navigateur, le shell Tauri et les
 * tests. Une clé de licence n'est jamais incluse dans l'état persisté.
 */

export const LICENSE_TOKEN_PREFIX = "UNIVIA1";
/** Clé publique Ed25519 de production, identique dans le client et le sidecar. Rotation = nouvelle release signée. */
export const UNIVIA_LICENSE_PUBLIC_KEY_B64URL = "0XhpG0ALUIJcHlpfoJ7UzcalNEZsGLeOJIJyBFJLW0A";
/** Clés publiques de confiance (rotation : ajouter la nouvelle, retirer l'ancienne après transition). */
export const UNIVIA_LICENSE_PUBLIC_KEYS_B64URL: string[] = [UNIVIA_LICENSE_PUBLIC_KEY_B64URL];
export const LICENSE_GRACE_DAYS = 30;
export const DESKTOP_PROTOCOL_VERSION = "1.0";

export function isValidLocalDnsName(value: string): boolean {
  const hostname = value.trim().toLowerCase();
  if (
    hostname.length < 3 ||
    hostname.length > 253 ||
    hostname.endsWith(".") ||
    !/^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(hostname)
  ) {
    return false;
  }
  return hostname.split(".").some((label) => !/^\d+$/.test(label));
}

export type DeploymentMode = "local" | "cloud";
export type LocalDeploymentProfile = "this_computer" | "dedicated_server";

export type OnboardingStep =
  | "welcome"
  | "license_pending"
  | "license_activated"
  | "password_chosen"
  | "mode_selected"
  | "local_server_verified"
  | "cloud_verified"
  | "admin_activated"
  | "readiness_checked"
  | "scanner_setup"
  | "tour_completed"
  | "ready";

export type LicenseStatus = "active" | "grace" | "read_only" | "revoked";

export type LicenseClaims = {
  issuer: "univia";
  version: 1;
  licenseId: string;
  schoolId: string;
  schoolSlug?: string;
  schoolName: string;
  isDemo?: boolean;
  issuedAt: string;
  expiresAt: string;
  graceDays?: 30;
  revokedAt?: string;
  package?: string;
  modules?: string[];
};

export type VerifiedLicense = {
  claims: LicenseClaims;
  fingerprint: string;
  status: LicenseStatus;
};

export type OnboardingState = {
  version: 1;
  step: OnboardingStep;
  mode?: DeploymentMode;
  localProfile?: LocalDeploymentProfile;
  schoolId?: string;
  schoolName?: string;
  license?: {
    fingerprint: string;
    expiresAt: string;
    status: LicenseStatus;
    lastVerifiedAt: string;
  };
  localServer?: {
    baseUrl: string;
    installationId: string;
    protocolVersion: string;
    lastVerifiedAt: string;
  };
  cloud?: {
    lastVerifiedAt: string;
  };
  adminEmail?: string;
  passwordChosenAt?: string;
  admin?: {
    userId: string;
    role: "director" | "admin";
    email?: string;
    schoolId?: string;
  };
  readinessCheckedAt?: string;
  scanner?: {
    status: "paired" | "skipped";
    verifiedAt: string;
    baseUrl: string;
    userId?: string;
  };
  tour?: "completed" | "skipped";
  lastError?: string;
};

export const initialOnboardingState = (): OnboardingState => ({
  version: 1,
  step: "welcome",
});

export type PasswordChoiceError = "too_short" | "needs_letter" | "needs_digit" | "mismatch" | "too_long";

/** Règles simples du mot de passe choisi juste après la licence. */
export function validatePasswordChoice(password: string, confirmation: string): PasswordChoiceError | null {
  if (password.length < 10) return "too_short";
  if (password.length > 200) return "too_long";
  if (!/[A-Za-zÀ-ÿ]/.test(password)) return "needs_letter";
  if (!/[0-9]/.test(password)) return "needs_digit";
  if (password !== confirmation) return "mismatch";
  return null;
}

export type OnboardingEvent =
  | { type: "begin_license" }
  | { type: "license_activated"; license: VerifiedLicense }
  | { type: "password_chosen"; email: string }
  | { type: "select_mode"; mode: DeploymentMode }
  | { type: "select_local_profile"; profile: LocalDeploymentProfile }
  | {
      type: "local_server_verified";
      server: OnboardingState["localServer"];
    }
  | { type: "cloud_verified" }
  | {
      type: "admin_activated";
      admin: NonNullable<OnboardingState["admin"]>;
    }
  | { type: "readiness_checked" }
  | {
      type: "scanner_setup";
      scanner: NonNullable<OnboardingState["scanner"]>;
    }
  | { type: "local_session_lost" }
  | { type: "complete_tour" }
  | { type: "skip_tour" }
  | { type: "reset" };

export type TransitionFailure =
  | "invalid_transition"
  | "license_required"
  | "license_revoked"
  | "mode_required"
  | "wrong_mode"
  | "environment_required"
  | "admin_required"
  | "school_mismatch";

export type TransitionResult =
  | { ok: true; state: OnboardingState }
  | { ok: false; error: TransitionFailure };

function transitionError(error: TransitionFailure): TransitionResult {
  return { ok: false, error };
}

/**
 * Applique une transition métier en vérifiant les préconditions.
 *
 * Le client ne peut donc pas transformer un simple booléen local en état
 * « prêt » : chaque étape dépend de la preuve précédente.
 */
export function advanceOnboarding(
  current: OnboardingState,
  event: OnboardingEvent
): TransitionResult {
  if (event.type === "reset") return { ok: true, state: initialOnboardingState() };

  if (event.type === "begin_license") {
    if (current.step !== "welcome") return transitionError("invalid_transition");
    return { ok: true, state: { ...current, step: "license_pending", lastError: undefined } };
  }

  if (event.type === "license_activated") {
    if (current.step !== "license_pending" && current.step !== "welcome") {
      return transitionError("invalid_transition");
    }
    if (event.license.status === "revoked") return transitionError("license_revoked");
    return {
      ok: true,
      state: {
        ...current,
        step: "license_activated",
        schoolId: event.license.claims.schoolId,
        schoolName: event.license.claims.schoolName,
        license: {
          fingerprint: event.license.fingerprint,
          expiresAt: event.license.claims.expiresAt,
          status: event.license.status,
          lastVerifiedAt: new Date().toISOString(),
        },
        lastError: undefined,
      },
    };
  }

  if (event.type === "password_chosen") {
    if (current.step !== "license_activated" || !current.schoolId) {
      return transitionError("license_required");
    }
    const email = event.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return transitionError("invalid_transition");
    return {
      ok: true,
      state: {
        ...current,
        step: "password_chosen",
        adminEmail: email,
        passwordChosenAt: new Date().toISOString(),
        lastError: undefined,
      },
    };
  }

  if (event.type === "select_mode") {
    if (event.mode !== "local" && event.mode !== "cloud") return transitionError("wrong_mode");
    if (current.step !== "password_chosen" || !current.schoolId) {
      return transitionError("license_required");
    }
    return {
      ok: true,
      state: { ...current, step: "mode_selected", mode: event.mode, lastError: undefined },
    };
  }

  if (event.type === "select_local_profile") {
    if (event.profile !== "this_computer" && event.profile !== "dedicated_server") {
      return transitionError("wrong_mode");
    }
    if (current.step !== "mode_selected" || current.mode !== "local") {
      return transitionError("wrong_mode");
    }
    return { ok: true, state: { ...current, localProfile: event.profile, localServer: undefined, lastError: undefined } };
  }

  if (event.type === "local_server_verified") {
    if (current.step !== "mode_selected" || current.mode !== "local" || !current.localProfile) {
      return transitionError("wrong_mode");
    }
    if (!event.server) return transitionError("environment_required");
    return {
      ok: true,
      state: { ...current, step: "local_server_verified", localServer: event.server, lastError: undefined },
    };
  }

  if (event.type === "cloud_verified") {
    if (current.step !== "mode_selected" || current.mode !== "cloud") {
      return transitionError("wrong_mode");
    }
    return {
      ok: true,
      state: { ...current, step: "cloud_verified", cloud: { lastVerifiedAt: new Date().toISOString() }, lastError: undefined },
    };
  }

  if (event.type === "admin_activated") {
    const environmentVerified =
      current.step === "local_server_verified" || current.step === "cloud_verified";
    if (!environmentVerified) return transitionError("environment_required");
    if (event.admin.schoolId && current.schoolId && event.admin.schoolId !== current.schoolId) {
      return transitionError("school_mismatch");
    }
    return {
      ok: true,
      state: { ...current, step: "admin_activated", admin: event.admin, lastError: undefined },
    };
  }

  if (event.type === "local_session_lost") {
    if (
      current.mode !== "local" ||
      !["admin_activated", "readiness_checked", "tour_completed", "ready"].includes(current.step)
    ) {
      return transitionError("invalid_transition");
    }
    const next = { ...current, step: "local_server_verified" } as OnboardingState;
    delete next.admin;
    delete next.readinessCheckedAt;
    delete next.tour;
    delete next.lastError;
    return { ok: true, state: next };
  }

  if (event.type === "readiness_checked") {
    if (current.step !== "admin_activated" || !current.admin) {
      return transitionError("admin_required");
    }
    return {
      ok: true,
      state: { ...current, step: "readiness_checked", readinessCheckedAt: new Date().toISOString() },
    };
  }

  if (event.type === "scanner_setup") {
    if (current.step !== "readiness_checked" || !current.mode || !current.schoolId) {
      return transitionError("environment_required");
    }
    if (
      !event.scanner ||
      (event.scanner.status !== "paired" && event.scanner.status !== "skipped") ||
      typeof event.scanner.baseUrl !== "string" ||
      !isIsoDate(event.scanner.verifiedAt) ||
      (event.scanner.userId !== undefined && typeof event.scanner.userId !== "string")
    ) {
      return transitionError("invalid_transition");
    }
    if (event.scanner.status === "paired" && !event.scanner.userId) {
      return transitionError("invalid_transition");
    }
    let base: URL;
    try {
      base = new URL(event.scanner.baseUrl);
    } catch {
      return transitionError("invalid_transition");
    }
    if (base.username || base.password || base.protocol !== "https:") {
      return transitionError("invalid_transition");
    }
    if (current.mode === "local") {
      if (!current.localServer || base.origin !== new URL(current.localServer.baseUrl).origin) {
        return transitionError("wrong_mode");
      }
    } else if (base.origin !== "https://univiaschool.vercel.app") {
      return transitionError("wrong_mode");
    }
    return {
      ok: true,
      state: { ...current, step: "scanner_setup", scanner: event.scanner, lastError: undefined },
    };
  }

  if (event.type === "complete_tour" || event.type === "skip_tour") {
    // Older setup states (and the offline Windows shell) can reach the tour
    // directly after readiness. Keep that path compatible; the web UI uses
    // scanner_setup as the intermediate step.
    if (current.step !== "scanner_setup" && current.step !== "readiness_checked") {
      return transitionError("invalid_transition");
    }
    return {
      ok: true,
      state: {
        ...current,
        step: "ready",
        tour: event.type === "complete_tour" ? "completed" : "skipped",
      },
    };
  }

  return transitionError("invalid_transition");
}

function decodeBase64Url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
    const binary = atob(padded);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}

function encodeHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function asBufferSource(bytes: Uint8Array): BufferSource {
  // TypeScript 5.6's DOM typings distinguish ArrayBuffer from
  // ArrayBufferLike, while WebCrypto accepts the decoded byte view at runtime.
  return bytes as unknown as BufferSource;
}

function isLicenseClaims(value: unknown): value is LicenseClaims {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const claims = value as Record<string, unknown>;
  return (
    claims.issuer === "univia" &&
    claims.version === 1 &&
    typeof claims.licenseId === "string" &&
    claims.licenseId.length >= 8 &&
    claims.licenseId.length <= 128 &&
    typeof claims.schoolId === "string" &&
    /^[A-Za-z0-9._:-]{2,128}$/.test(claims.schoolId) &&
    (claims.schoolSlug === undefined ||
      (typeof claims.schoolSlug === "string" &&
        /^[A-Za-z0-9._:-]{2,128}$/.test(claims.schoolSlug))) &&
    (claims.isDemo === undefined || typeof claims.isDemo === "boolean") &&
    typeof claims.schoolName === "string" &&
    claims.schoolName.trim().length >= 2 &&
    claims.schoolName.length <= 200 &&
    typeof claims.issuedAt === "string" &&
    typeof claims.expiresAt === "string" &&
    (claims.graceDays === undefined || claims.graceDays === LICENSE_GRACE_DAYS) &&
    (claims.revokedAt === undefined || typeof claims.revokedAt === "string") &&
    (claims.package === undefined ||
      (typeof claims.package === "string" && claims.package.length <= 60)) &&
    (claims.modules === undefined ||
      (Array.isArray(claims.modules) && claims.modules.length <= 20 &&
        claims.modules.every((m) => typeof m === "string" && /^[a-z_]{2,40}$/.test(m))))
  );
}

function parseIsoDate(value: string): number | null {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

export function calculateLicenseStatusAt(
  claims: LicenseClaims,
  options: { now?: Date; revokedLicenseIds?: Iterable<string> } = {}
): LicenseStatus | null {
  if (!isLicenseClaims(claims)) return null;
  const revoked = options.revokedLicenseIds
    ? new Set(options.revokedLicenseIds)
    : undefined;
  if (revoked?.has(claims.licenseId)) return "revoked";
  return licenseStatus(claims, options.now?.getTime() ?? Date.now());
}

function licenseStatus(claims: LicenseClaims, now: number): LicenseStatus | null {
  const expiresAt = parseIsoDate(claims.expiresAt);
  const issuedAt = parseIsoDate(claims.issuedAt);
  const MAX_LICENSE_MS = 400 * 24 * 60 * 60 * 1000; // licence annuelle + marge
  if (
    expiresAt === null ||
    issuedAt === null ||
    expiresAt <= issuedAt ||
    expiresAt - issuedAt > MAX_LICENSE_MS ||
    issuedAt > now + 5 * 60 * 1000
  ) {
    return null;
  }
  const revokedAt = claims.revokedAt ? parseIsoDate(claims.revokedAt) : null;
  if (claims.revokedAt && revokedAt === null) return null;
  if (revokedAt !== null && revokedAt <= now) return "revoked";
  if (now < expiresAt) return "active";
  if (now < expiresAt + LICENSE_GRACE_DAYS * 24 * 60 * 60 * 1000) return "grace";
  return "read_only";
}

export type LicenseVerificationFailure =
  | "invalid_format"
  | "invalid_encoding"
  | "invalid_signature"
  | "invalid_claims"
  | "school_mismatch"
  | "public_key_unavailable"
  | "verification_unavailable";

export type LicenseVerificationResult =
  | { ok: true; license: VerifiedLicense }
  | { ok: false; error: LicenseVerificationFailure };

/**
 * Vérifie un jeton signé Ed25519.
 *
 * Le jeton est public (il ne contient pas de secret) mais il n'est pas
 * enregistré dans l'état d'onboarding. La clé publique doit être distribuée
 * dans le binaire/configuration publique, jamais une clé privée.
 */
export async function verifyLicenseToken(
  token: string,
  publicKeyBase64Url: string | undefined,
  options: {
    expectedSchoolId?: string;
    now?: Date;
    /** Identifiants révoqués, issus d'une liste signée vérifiée (verifyRevocationListToken). */
    revokedLicenseIds?: Iterable<string>;
  } = {}
): Promise<LicenseVerificationResult> {
  if (typeof token !== "string" || token.length > 4096) {
    return { ok: false, error: "invalid_format" };
  }
  if (!token.startsWith(`${LICENSE_TOKEN_PREFIX}.`)) {
    return { ok: false, error: "invalid_format" };
  }
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== LICENSE_TOKEN_PREFIX) {
    return { ok: false, error: "invalid_format" };
  }
  if (!publicKeyBase64Url) return { ok: false, error: "public_key_unavailable" };

  const payloadBytes = decodeBase64Url(parts[1]);
  const signatureBytes = decodeBase64Url(parts[2]);
  const publicKeyBytes = decodeBase64Url(publicKeyBase64Url);
  if (!payloadBytes || !signatureBytes || !publicKeyBytes) {
    return { ok: false, error: "invalid_encoding" };
  }
  if (publicKeyBytes.length !== 32 || signatureBytes.length !== 64) {
    return { ok: false, error: "invalid_encoding" };
  }

  let claims: unknown;
  try {
    claims = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return { ok: false, error: "invalid_claims" };
  }
  if (!isLicenseClaims(claims)) return { ok: false, error: "invalid_claims" };

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      asBufferSource(publicKeyBytes),
      { name: "Ed25519" },
      false,
      ["verify"]
    );
    const valid = await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      asBufferSource(signatureBytes),
      asBufferSource(payloadBytes)
    );
    if (!valid) return { ok: false, error: "invalid_signature" };
    // Signature d'abord : ne jamais révéler l'école d'un jeton non authentique.
    if (options.expectedSchoolId && claims.schoolId !== options.expectedSchoolId) {
      return { ok: false, error: "school_mismatch" };
    }
    const nowMs = options.now?.getTime() ?? Date.now();
    if (options.revokedLicenseIds && new Set(options.revokedLicenseIds).has(claims.licenseId)) {
      const fingerprint = encodeHex(
        new Uint8Array(await crypto.subtle.digest("SHA-256", asBufferSource(payloadBytes)))
      );
      return { ok: true, license: { claims, fingerprint, status: "revoked" } };
    }
    const status = licenseStatus(claims, nowMs);
    if (!status) return { ok: false, error: "invalid_claims" };
    const fingerprint = encodeHex(
      new Uint8Array(await crypto.subtle.digest("SHA-256", asBufferSource(payloadBytes)))
    );
    return { ok: true, license: { claims, fingerprint, status } };
  } catch {
    return { ok: false, error: "verification_unavailable" };
  }
}


export const REVOCATION_TOKEN_PREFIX = "UNIVIA-REV1";
/** Endpoint officiel de distribution (même origine en Web, absolu en local). */
export const REVOCATION_LIST_PATH = "/api/license/revocation";
export const REVOCATION_LIST_OFFICIAL_URL =
  "https://univiaschool.vercel.app/api/license/revocation";
/** Une liste signée vaut au plus 45 jours ; au-delà elle est refusée. */
export const REVOCATION_LIST_MAX_VALIDITY_MS = 45 * 24 * 60 * 60 * 1000;
/**
 * Politique hors ligne explicite : une copie vérifiée reste utilisable
 * jusqu'à son expiration signée (≤ 45 jours). Passé ce délai sans
 * rafraîchissement réussi, le serveur local passe en lecture seule
 * (données préservées) et le setup refuse toute nouvelle activation.
 */
export const REVOCATION_CLOCK_SKEW_MS = 5 * 60 * 1000;

export type RevocationListClaims = {
  issuer: "univia";
  version: 1;
  /** Séquence strictement croissante à chaque publication (anti-rollback). */
  sequence: number;
  issuedAt: string;
  expiresAt: string;
  revokedLicenseIds: string[];
};

export type VerifiedRevocationList = {
  token: string;
  sequence: number;
  issuedAt: string;
  expiresAt: string;
  revokedLicenseIds: string[];
};

export type RevocationVerificationFailure =
  | LicenseVerificationFailure
  | "revocation_expired"
  | "revocation_rollback";

export type RevocationVerificationResult =
  | { ok: true; list: VerifiedRevocationList; revokedLicenseIds: string[]; issuedAt: string }
  | { ok: false; error: RevocationVerificationFailure };

function isRevocationClaims(value: unknown): value is RevocationListClaims {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    record.issuer === "univia" &&
    record.version === 1 &&
    typeof record.sequence === "number" &&
    Number.isSafeInteger(record.sequence) &&
    record.sequence >= 1 &&
    typeof record.issuedAt === "string" &&
    Number.isFinite(Date.parse(record.issuedAt)) &&
    typeof record.expiresAt === "string" &&
    Number.isFinite(Date.parse(record.expiresAt)) &&
    Array.isArray(record.revokedLicenseIds) &&
    record.revokedLicenseIds.length <= 10000 &&
    record.revokedLicenseIds.every(
      (id) => typeof id === "string" && id.length >= 8 && id.length <= 128
    ) &&
    new Set(record.revokedLicenseIds as string[]).size ===
      (record.revokedLicenseIds as string[]).length
  );
}

/**
 * Liste de révocation signée Ed25519 (clé publique uniquement côté client),
 * versionnée par `sequence`, datée et expirante. La rotation de clé se fait
 * par release : pendant la transition, l'ancienne et la nouvelle clé
 * publiques sont toutes deux de confiance, puis l'ancienne est retirée.
 * Refuse : signature invalide, liste expirée, validité > 45 jours,
 * horodatage futur, et rollback (séquence ou issuedAt qui recule par
 * rapport à la dernière liste vérifiée fournie en `cached`).
 */
export async function verifyRevocationListToken(
  token: string,
  publicKeyBase64Url: string | string[] | undefined,
  options: { now?: Date; cached?: VerifiedRevocationList | null } = {}
): Promise<RevocationVerificationResult> {
  if (typeof token !== "string" || token.length > 262144) {
    return { ok: false, error: "invalid_format" };
  }
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== REVOCATION_TOKEN_PREFIX) {
    return { ok: false, error: "invalid_format" };
  }
  const publicKeys = (Array.isArray(publicKeyBase64Url)
    ? publicKeyBase64Url
    : publicKeyBase64Url
      ? [publicKeyBase64Url]
      : []
  ).filter(Boolean);
  if (publicKeys.length === 0) return { ok: false, error: "public_key_unavailable" };
  const payloadBytes = decodeBase64Url(parts[1]);
  const signatureBytes = decodeBase64Url(parts[2]);
  if (!payloadBytes || !signatureBytes || signatureBytes.length !== 64) {
    return { ok: false, error: "invalid_encoding" };
  }
  let claims: unknown;
  try {
    claims = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return { ok: false, error: "invalid_claims" };
  }
  if (!isRevocationClaims(claims)) return { ok: false, error: "invalid_claims" };

  let signatureValid = false;
  for (const publicKey of publicKeys) {
    const publicKeyBytes = decodeBase64Url(publicKey);
    if (!publicKeyBytes || publicKeyBytes.length !== 32) continue;
    try {
      const key = await crypto.subtle.importKey(
        "raw",
        asBufferSource(publicKeyBytes),
        { name: "Ed25519" },
        false,
        ["verify"]
      );
      if (
        await crypto.subtle.verify(
          { name: "Ed25519" },
          key,
          asBufferSource(signatureBytes),
          asBufferSource(payloadBytes)
        )
      ) {
        signatureValid = true;
        break;
      }
    } catch {
      return { ok: false, error: "verification_unavailable" };
    }
  }
  if (!signatureValid) return { ok: false, error: "invalid_signature" };

  const now = options.now?.getTime() ?? Date.now();
  const issuedAt = Date.parse(claims.issuedAt);
  const expiresAt = Date.parse(claims.expiresAt);
  if (
    expiresAt <= issuedAt ||
    expiresAt - issuedAt > REVOCATION_LIST_MAX_VALIDITY_MS ||
    issuedAt > now + REVOCATION_CLOCK_SKEW_MS
  ) {
    return { ok: false, error: "invalid_claims" };
  }
  if (expiresAt <= now) return { ok: false, error: "revocation_expired" };
  const cached = options.cached;
  if (cached) {
    const cachedIssuedAt = Date.parse(cached.issuedAt);
    if (
      claims.sequence < cached.sequence ||
      issuedAt < cachedIssuedAt ||
      (claims.sequence === cached.sequence && token !== cached.token)
    ) {
      return { ok: false, error: "revocation_rollback" };
    }
  }
  const list: VerifiedRevocationList = {
    token,
    sequence: claims.sequence,
    issuedAt: claims.issuedAt,
    expiresAt: claims.expiresAt,
    revokedLicenseIds: [...claims.revokedLicenseIds],
  };
  return { ok: true, list, revokedLicenseIds: list.revokedLicenseIds, issuedAt: list.issuedAt };
}

/** Fraîcheur d'une copie vérifiée à un instant donné (politique hors ligne). */
export function revocationListFreshness(
  list: VerifiedRevocationList | null | undefined,
  now: Date = new Date()
): "missing" | "fresh" | "expired" {
  if (!list) return "missing";
  return Date.parse(list.expiresAt) > now.getTime() ? "fresh" : "expired";
}

export type RevocationFetchResult =
  | { ok: true; list: VerifiedRevocationList; source: "network" | "cache" }
  | {
      ok: false;
      error: "unreachable" | "invalid_response" | RevocationVerificationFailure;
      /** Dernière copie vérifiée, même expirée, pour diagnostic/lecture seule. */
      cached: VerifiedRevocationList | null;
    };

/**
 * Récupère la liste signée depuis la source officielle, la vérifie et
 * refuse tout rollback par rapport au cache. Hors ligne : retombe sur la
 * copie vérifiée si elle est encore fraîche, sinon échoue explicitement
 * (jamais de liste vide silencieuse).
 */
export async function fetchRevocationList(options: {
  endpoint?: string;
  fetcher?: typeof fetch;
  publicKey?: string | string[];
  cached?: VerifiedRevocationList | null;
  now?: Date;
  timeoutMs?: number;
  allowInsecureLoopback?: boolean;
}): Promise<RevocationFetchResult> {
  const endpoint = options.endpoint ?? REVOCATION_LIST_PATH;
  const cached = options.cached ?? null;
  const now = options.now ?? new Date();
  if (/^https?:\/\//i.test(endpoint)) {
    let url: URL;
    try {
      url = new URL(endpoint);
    } catch {
      return { ok: false, error: "invalid_response", cached };
    }
    const loopback = ["127.0.0.1", "localhost", "::1"].includes(url.hostname);
    if (
      url.username ||
      url.password ||
      (url.protocol !== "https:" && !(options.allowInsecureLoopback && loopback))
    ) {
      return { ok: false, error: "invalid_response", cached };
    }
  } else if (!endpoint.startsWith("/")) {
    return { ok: false, error: "invalid_response", cached };
  }
  const fetcher = options.fetcher ?? fetch;
  let token: string | null = null;
  try {
    const response = await fetchWithTimeout(
      fetcher,
      endpoint,
      { headers: { Accept: "application/json" }, cache: "no-store", redirect: "error" },
      options.timeoutMs ?? 5000
    );
    if (!response.ok) throw new Error("revocation_http_error");
    const body = (await response.json()) as { token?: unknown };
    token = typeof body?.token === "string" ? body.token : null;
    if (!token) return { ok: false, error: "invalid_response", cached };
  } catch {
    if (revocationListFreshness(cached, now) === "fresh" && cached) {
      return { ok: true, list: cached, source: "cache" };
    }
    return { ok: false, error: "unreachable", cached };
  }
  const verified = await verifyRevocationListToken(
    token,
    options.publicKey ?? UNIVIA_LICENSE_PUBLIC_KEYS_B64URL,
    { now, cached }
  );
  if (!verified.ok) {
    // Une réponse invalide/rollback n'écrase jamais le cache ; si le cache
    // est encore frais on continue avec lui, sinon on échoue fermé.
    if (revocationListFreshness(cached, now) === "fresh" && cached) {
      return { ok: true, list: cached, source: "cache" };
    }
    return { ok: false, error: verified.error, cached };
  }
  return { ok: true, list: verified.list, source: "network" };
}

export const REVOCATION_CACHE_KEY = "univia.revocation-list.v1";

export type RevocationCacheStorage = {
  load: () => Promise<VerifiedRevocationList | null> | VerifiedRevocationList | null;
  save: (list: VerifiedRevocationList) => Promise<void> | void;
};

/**
 * Cache navigateur de la liste signée (jeton public signé, aucun secret).
 * Le contenu stocké est revérifié cryptographiquement à chaque lecture :
 * un localStorage falsifié ne peut ni inventer ni faire reculer la liste.
 * L'expiration n'efface pas la copie : elle sert de plancher anti-rollback.
 */
export function createBrowserRevocationCache(
  publicKey: string | string[] = UNIVIA_LICENSE_PUBLIC_KEYS_B64URL
): RevocationCacheStorage {
  return {
    async load() {
      try {
        const raw = window.localStorage.getItem(REVOCATION_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { token?: unknown };
        if (typeof parsed?.token !== "string") return null;
        // now = issuedAt inconnu avant vérification : on vérifie la
        // signature sans rejeter une copie expirée (plancher anti-rollback),
        // en datant le contrôle à l'émission revendiquée si elle est passée.
        const payload = parsed.token.split(".")[1];
        const decoded = payload ? decodeBase64Url(payload) : null;
        let claimedIssuedAt = Date.now();
        if (decoded) {
          try {
            const claims = JSON.parse(new TextDecoder().decode(decoded)) as {
              issuedAt?: unknown;
            };
            if (typeof claims.issuedAt === "string") {
              claimedIssuedAt = Math.min(Date.parse(claims.issuedAt) || Date.now(), Date.now());
            }
          } catch {
            return null;
          }
        }
        const verified = await verifyRevocationListToken(parsed.token, publicKey, {
          now: new Date(claimedIssuedAt),
        });
        return verified.ok ? verified.list : null;
      } catch {
        return null;
      }
    },
    save(list) {
      try {
        window.localStorage.setItem(
          REVOCATION_CACHE_KEY,
          JSON.stringify({ token: list.token, sequence: list.sequence })
        );
      } catch {
        /* stockage indisponible : la vérification réseau reste la source */
      }
    },
  };
}

/** fetch borné dans le temps : une sonde ne pend jamais l'assistant. */
export async function fetchWithTimeout(
  fetcher: typeof fetch,
  input: string,
  init: RequestInit = {},
  timeoutMs = 5000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetcher(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export type LocalServerProbe =
  | {
      ok: true;
      server: NonNullable<OnboardingState["localServer"]>;
    }
  | {
      ok: false;
      error: "invalid_url" | "tls_required" | "unreachable" | "invalid_response" | "school_mismatch" | "incompatible";
    };

type LocalServerHealth = {
  status?: unknown;
  installationId?: unknown;
  schoolId?: unknown;
  protocolVersion?: unknown;
};

function protocolIsCompatible(version: string): boolean {
  const match = /^(\d+)\.(\d+)$/.exec(version);
  const expected = /^(\d+)\.(\d+)$/.exec(DESKTOP_PROTOCOL_VERSION);
  if (!match || !expected) return false;
  const minor = Number(match[2]);
  return (
    Number(match[1]) === Number(expected[1]) &&
    minor >= Number(expected[2]) &&
    minor <= Number(expected[2]) + 2
  );
}

export async function probeLocalServer(
  baseUrl: string,
  expectedSchoolId: string,
  fetcher: typeof fetch = fetch,
  options: { timeoutMs?: number; setupToken?: string } = {}
): Promise<LocalServerProbe> {
  let url: URL;
  try {
    url = new URL(baseUrl);
    if (url.username || url.password) return { ok: false, error: "invalid_url" };
    if (url.protocol !== "https:") return { ok: false, error: "tls_required" };
    url.pathname = `${url.pathname.replace(/\/$/, "")}/.well-known/univia/health`;
    url.search = "";
    url.hash = "";
  } catch {
    return { ok: false, error: "invalid_url" };
  }

  let response: Response;
  try {
    response = await fetchWithTimeout(
      fetcher,
      url.toString(),
      {
        headers: {
          Accept: "application/json",
          ...(options.setupToken ? { "x-univia-setup-token": options.setupToken } : {}),
        },
      },
      options.timeoutMs
    );
  } catch {
    return { ok: false, error: "unreachable" };
  }
  if (!response.ok) return { ok: false, error: "unreachable" };

  let health: LocalServerHealth;
  try {
    health = (await response.json()) as LocalServerHealth;
  } catch {
    return { ok: false, error: "invalid_response" };
  }
  if (
    health.status !== "ok" ||
    typeof health.installationId !== "string" ||
    health.installationId.trim().length === 0 ||
    health.installationId.length > 128 ||
    typeof health.schoolId !== "string" ||
    typeof health.protocolVersion !== "string"
  ) {
    return { ok: false, error: "invalid_response" };
  }
  if (health.schoolId !== expectedSchoolId) return { ok: false, error: "school_mismatch" };
  if (!protocolIsCompatible(health.protocolVersion)) return { ok: false, error: "incompatible" };

  return {
    ok: true,
    server: {
      baseUrl: new URL(baseUrl).toString().replace(/\/$/, ""),
      installationId: health.installationId,
      protocolVersion: health.protocolVersion,
      lastVerifiedAt: new Date().toISOString(),
    },
  };
}

export type CloudProbe =
  | { ok: true; checkedAt: string }
  | { ok: false; error: "unreachable" | "invalid_response" };

export async function probeCloud(
  endpoint = "/api/health",
  fetcher: typeof fetch = fetch,
  options: { timeoutMs?: number } = {}
): Promise<CloudProbe> {
  try {
    const response = await fetchWithTimeout(
      fetcher,
      endpoint,
      { headers: { Accept: "application/json" } },
      options.timeoutMs
    );
    if (!response.ok) return { ok: false, error: "unreachable" };
    const body = (await response.json()) as { status?: unknown };
    if (body.status !== "ok") return { ok: false, error: "invalid_response" };
    return { ok: true, checkedAt: new Date().toISOString() };
  } catch {
    return { ok: false, error: "unreachable" };
  }
}

export type AuthenticatedAdmin =
  | { ok: true; userId: string; role: "director" | "admin"; email?: string; schoolId?: string }
  | {
      ok: false;
      error: "unauthenticated" | "unavailable" | "invalid_response" | "school_mismatch";
    };

export async function probeAuthenticatedAdmin(
  endpoint = "/api/auth/context",
  fetcher: typeof fetch = fetch,
  options: { expectedSchoolId?: string; timeoutMs?: number } = {}
): Promise<AuthenticatedAdmin> {
  try {
    const response = await fetchWithTimeout(
      fetcher,
      endpoint,
      { headers: { Accept: "application/json" } },
      options.timeoutMs
    );
    if (response.status === 401) return { ok: false, error: "unauthenticated" };
    if (!response.ok) return { ok: false, error: "unavailable" };
    const body = (await response.json()) as {
      user?: { id?: unknown; email?: unknown };
      role?: unknown;
      schoolId?: unknown;
      school?: { id?: unknown; slug?: unknown } | null;
    };
    if (
      typeof body.user?.id !== "string" ||
      body.user.id.length === 0 ||
      (body.role !== "director" && body.role !== "admin")
    ) {
      return { ok: false, error: "invalid_response" };
    }
    const schoolId =
      typeof body.schoolId === "string"
        ? body.schoolId
        : typeof body.school?.id === "string"
          ? body.school.id
          : undefined;
    const schoolSlug =
      typeof body.school?.slug === "string" ? body.school.slug : undefined;
    // La licence est liée au code/slug de l'école (ex. « principal »),
    // le compte renvoie l'UUID et le slug : l'un des deux doit correspondre.
    // Un directeur d'une autre école ne valide jamais cette installation.
    const expected = options.expectedSchoolId;
    const matches =
      !expected ||
      schoolId === expected ||
      (schoolSlug !== undefined &&
        schoolSlug.toLowerCase() === expected.toLowerCase());
    if (!matches) {
      return { ok: false, error: "school_mismatch" };
    }
    return {
      ok: true,
      userId: body.user.id,
      role: body.role,
      email: typeof body.user.email === "string" ? body.user.email : undefined,
      // Identifiant retenu : celui de la licence quand il correspond,
      // pour que la suite de l'onboarding compare la même valeur.
      schoolId: expected && matches ? expected : schoolId,
    };
  } catch {
    return { ok: false, error: "unavailable" };
  }
}

export type OnboardingStorage = {
  load: () => OnboardingState | null;
  save: (state: OnboardingState) => void;
  clear: () => void;
};

const STORAGE_KEY = "univia.desktop.onboarding.v1";

function isStep(value: unknown): value is OnboardingStep {
  return (
    typeof value === "string" &&
    [
      "welcome",
      "license_pending",
      "license_activated",
      "password_chosen",
      "mode_selected",
      "local_server_verified",
      "cloud_verified",
      "admin_activated",
      "readiness_checked",
      "scanner_setup",
      "tour_completed",
      "ready",
    ].includes(value)
  );
}

const STEP_ORDER: OnboardingStep[] = [
  "welcome",
  "license_pending",
  "license_activated",
  "password_chosen",
  "mode_selected",
  "local_server_verified",
  "cloud_verified",
  "admin_activated",
  "readiness_checked",
  "scanner_setup",
  "tour_completed",
  "ready",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

/**
 * Validation stricte de l'état persisté : un localStorage falsifié en
 * « ready » sans licence/mode/admin/preuve est rejeté, pas cru.
 */
export function validateOnboardingState(value: unknown): OnboardingState | null {
  if (!isRecord(value)) return null;
  if ("licenseToken" in value || "rawLicense" in value || "password" in value) return null;
  if (value.version !== 1 || !isStep(value.step)) return null;
  const step = value.step;
  const atLeast = (target: OnboardingStep) =>
    STEP_ORDER.indexOf(step) >= STEP_ORDER.indexOf(target);

  if (value.mode !== undefined && value.mode !== "local" && value.mode !== "cloud") return null;
  if (value.localProfile !== undefined && value.localProfile !== "this_computer" && value.localProfile !== "dedicated_server") return null;
  if (value.mode === "cloud" && value.localProfile !== undefined) return null;
  if (value.schoolId !== undefined && (typeof value.schoolId !== "string" || !/^[A-Za-z0-9._:-]{2,128}$/.test(value.schoolId))) return null;
  if (value.schoolName !== undefined && (typeof value.schoolName !== "string" || value.schoolName.trim().length < 2 || value.schoolName.length > 200)) return null;
  if (value.tour !== undefined && value.tour !== "completed" && value.tour !== "skipped") return null;
  if (value.readinessCheckedAt !== undefined && !isIsoDate(value.readinessCheckedAt)) return null;

  if (atLeast("license_activated")) {
    if (!value.schoolId || !isRecord(value.license)) return null;
    const license = value.license;
    if (
      typeof license.fingerprint !== "string" ||
      !/^[a-f0-9]{64}$/.test(license.fingerprint) ||
      !isIsoDate(license.expiresAt) ||
      !isIsoDate(license.lastVerifiedAt) ||
      !["active", "grace", "read_only", "revoked"].includes(String(license.status))
    ) {
      return null;
    }
  }
  if (value.adminEmail !== undefined && (typeof value.adminEmail !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.adminEmail))) return null;
  if (value.passwordChosenAt !== undefined && !isIsoDate(value.passwordChosenAt)) return null;
  // Étape mot de passe jamais sautée sans confirmation serveur : un état
  // au-delà de license_activated sans adminEmail + passwordChosenAt
  // (ancien état, erreur de création, reprise) est ramené à
  // license_activated, l'étape est re-proposée. Bug 2027-01-02.
  const passwordConfirmed = Boolean(value.adminEmail && value.passwordChosenAt);
  if (atLeast("password_chosen") && !passwordConfirmed) {
    return validateOnboardingState({
      ...value, step: "license_activated",
      mode: undefined, localProfile: undefined, localServer: undefined,
      admin: undefined, readinessCheckedAt: undefined, scanner: undefined,
      tour: undefined,
    });
  }
  if (atLeast("mode_selected") && !value.mode) return null;
  if (step === "mode_selected" && value.mode === "local" && value.localProfile !== undefined) {
    if (value.localProfile !== "this_computer" && value.localProfile !== "dedicated_server") return null;
  }
  if (step !== "mode_selected" && value.mode === "local" && value.localProfile !== "this_computer" && value.localProfile !== "dedicated_server") return null;
  if (step === "local_server_verified" || (atLeast("admin_activated") && value.mode === "local")) {
    if (!isRecord(value.localServer)) return null;
    const server = value.localServer;
    if (
      typeof server.baseUrl !== "string" ||
      typeof server.installationId !== "string" ||
      !server.installationId ||
      typeof server.protocolVersion !== "string" ||
      !isIsoDate(server.lastVerifiedAt)
    ) {
      return null;
    }
    try {
      const url = new URL(server.baseUrl);
      if (url.protocol !== "https:" || url.username || url.password) return null;
    } catch {
      return null;
    }
  }
  if (atLeast("admin_activated")) {
    if (!isRecord(value.admin)) return null;
    const admin = value.admin;
    if (
      typeof admin.userId !== "string" ||
      !admin.userId ||
      (admin.role !== "director" && admin.role !== "admin")
    ) {
      return null;
    }
    if (admin.schoolId !== undefined && admin.schoolId !== value.schoolId) return null;
  }
  if (atLeast("readiness_checked") && !isIsoDate(value.readinessCheckedAt)) return null;
  if (step === "scanner_setup" || (step === "ready" && value.scanner !== undefined)) {
    if (!isRecord(value.scanner)) return null;
    const scanner = value.scanner;
    if (
      (scanner.status !== "paired" && scanner.status !== "skipped") ||
      !isIsoDate(scanner.verifiedAt) ||
      typeof scanner.baseUrl !== "string" ||
      (scanner.status === "paired" && (typeof scanner.userId !== "string" || scanner.userId.length === 0)) ||
      (scanner.userId !== undefined && typeof scanner.userId !== "string")
    ) {
      return null;
    }
    try {
      const base = new URL(scanner.baseUrl);
      if (base.username || base.password || base.protocol !== "https:") return null;
      if (value.mode === "local") {
        const server = value.localServer as { baseUrl?: string } | undefined;
        if (!server?.baseUrl || base.origin !== new URL(server.baseUrl).origin) return null;
      } else if (base.origin !== "https://univiaschool.vercel.app") {
        return null;
      }
    } catch {
      return null;
    }
  }
  if (step === "ready" && !value.tour) return null;
  return value as unknown as OnboardingState;
}

// Snapshot caché : useSyncExternalStore exige une référence stable tant que
// le contenu stocké n'a pas changé.
let cachedRaw: string | null = null;
let cachedState: OnboardingState | null = null;

/**
 * Stockage navigateur de reprise. Il ne persiste que des métadonnées et
 * refuse explicitement les anciennes formes qui auraient contenu un secret.
 * Le shell Tauri pourra fournir un adaptateur équivalent adossé au coffre OS.
 */
export function createBrowserOnboardingStorage(): OnboardingStorage {
  return {
    load() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw === cachedRaw) return cachedState;
        cachedRaw = raw;
        cachedState = raw ? validateOnboardingState(JSON.parse(raw) as unknown) : null;
        return cachedState;
      } catch {
        cachedRaw = null;
        cachedState = null;
        return null;
      }
    },
    save(state) {
      const safeState = { ...state } as OnboardingState & {
        licenseToken?: unknown;
        rawLicense?: unknown;
      };
      delete safeState.licenseToken;
      delete safeState.rawLicense;
      const raw = JSON.stringify(safeState);
      window.localStorage.setItem(STORAGE_KEY, raw);
      cachedRaw = raw;
      cachedState = validateOnboardingState(safeState);
    },
    clear() {
      window.localStorage.removeItem(STORAGE_KEY);
      cachedRaw = null;
      cachedState = null;
    },
  };
}


export type LocalAdminAuthentication =
  | {
      ok: true;
      token: string;
      expiresAt: string;
      userId: string;
      role: "director" | "admin";
      schoolId: string;
    }
  | {
      ok: false;
      error:
        | "invalid_url"
        | "tls_required"
        | "unreachable"
        | "invalid_credentials"
        | "account_locked"
        | "not_authorized"
        | "invalid_response"
        | "school_mismatch";
    };

/**
 * Authentifie un directeur contre le compte LocalAuth de l'établissement.
 *
 * Le bearer opaque n'est retourné qu'à l'appelant : cette fonction ne le
 * persiste jamais. La vérification du contexte relie ensuite la session au
 * schoolId attendu. Les cookies sont volontairement désactivés car le setup
 * hébergé est cross-origin ; aucun token Supabase n'est réutilisé.
 */
export async function authenticateLocalAdmin(
  baseUrl: string,
  expectedSchoolId: string,
  username: string,
  password: string,
  fetcher: typeof fetch = fetch,
  options: { timeoutMs?: number; now?: Date } = {}
): Promise<LocalAdminAuthentication> {
  let loginUrl: URL;
  let contextUrl: URL;
  try {
    const base = new URL(baseUrl);
    if (base.username || base.password) return { ok: false, error: "invalid_url" };
    if (base.protocol !== "https:") return { ok: false, error: "tls_required" };
    base.pathname = `${base.pathname.replace(/\/+$/, "")}/api/auth/login`;
    base.search = "";
    base.hash = "";
    loginUrl = base;
    contextUrl = new URL(baseUrl);
    contextUrl.pathname = `${contextUrl.pathname.replace(/\/+$/, "")}/api/auth/context`;
    contextUrl.search = "";
    contextUrl.hash = "";
  } catch {
    return { ok: false, error: "invalid_url" };
  }

  let response: Response;
  try {
    response = await fetchWithTimeout(
      fetcher,
      loginUrl.toString(),
      {
        method: "POST",
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ username: username.trim(), password }),
      },
      options.timeoutMs
    );
  } catch {
    return { ok: false, error: "unreachable" };
  }

  if (response.status === 401) return { ok: false, error: "invalid_credentials" };
  if (response.status === 423) return { ok: false, error: "account_locked" };
  if (response.status === 403) return { ok: false, error: "not_authorized" };
  if (!response.ok) return { ok: false, error: "unreachable" };

  let body: {
    token?: unknown;
    expiresAt?: unknown;
    user?: { id?: unknown };
    role?: unknown;
    schoolId?: unknown;
  };
  try {
    body = (await response.json()) as typeof body;
  } catch {
    return { ok: false, error: "invalid_response" };
  }

  const now = options.now ?? new Date();
  const expiry = typeof body.expiresAt === "string" ? Date.parse(body.expiresAt) : NaN;
  if (
    typeof body.token !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(body.token) ||
    typeof body.user?.id !== "string" ||
    body.user.id.length === 0 ||
    body.user.id.length > 128 ||
    body.role !== "direction" ||
    typeof body.schoolId !== "string" ||
    body.schoolId !== expectedSchoolId ||
    !Number.isFinite(expiry) ||
    expiry <= now.getTime() ||
    expiry > now.getTime() + 12 * 60 * 60 * 1000 + 60_000
  ) {
    if (typeof body.schoolId === "string" && body.schoolId !== expectedSchoolId) {
      return { ok: false, error: "school_mismatch" };
    }
    if (body.role !== "direction") return { ok: false, error: "not_authorized" };
    return { ok: false, error: "invalid_response" };
  }

  const token = body.token;
  const authenticated = await probeAuthenticatedAdmin(
    contextUrl.toString(),
    (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("Authorization", `Bearer ${token}`);
      return fetcher(input, {
        ...init,
        headers,
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
      });
    },
    { expectedSchoolId, timeoutMs: options.timeoutMs }
  );
  if (!authenticated.ok) {
    return {
      ok: false,
      error:
        authenticated.error === "school_mismatch"
          ? "school_mismatch"
          : authenticated.error === "unauthenticated"
            ? "invalid_credentials"
            : authenticated.error === "invalid_response"
              ? "invalid_response"
              : "unreachable",
    };
  }
  if (authenticated.userId !== body.user.id) {
    return { ok: false, error: "invalid_response" };
  }

  return {
    ok: true,
    token,
    expiresAt: body.expiresAt as string,
    userId: authenticated.userId,
    role: authenticated.role,
    schoolId: expectedSchoolId,
  };
}
