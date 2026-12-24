/**
 * Contrat partagé du premier démarrage desktop.
 *
 * Ce module ne connaît ni Supabase ni Tauri. Il contient uniquement les règles
 * qui doivent rester identiques dans le navigateur, le shell Tauri et les
 * tests. Une clé de licence n'est jamais incluse dans l'état persisté.
 */

export const LICENSE_TOKEN_PREFIX = "UNIVIA1";
export const LICENSE_GRACE_DAYS = 30;
export const DESKTOP_PROTOCOL_VERSION = "1.0";

export type DeploymentMode = "local" | "cloud";

export type OnboardingStep =
  | "welcome"
  | "license_pending"
  | "license_activated"
  | "mode_selected"
  | "local_server_verified"
  | "cloud_verified"
  | "admin_activated"
  | "readiness_checked"
  | "tour_completed"
  | "ready";

export type LicenseStatus = "active" | "grace" | "read_only" | "revoked";

export type LicenseClaims = {
  issuer: "univia";
  version: 1;
  licenseId: string;
  schoolId: string;
  schoolName: string;
  issuedAt: string;
  expiresAt: string;
  graceDays?: 30;
  revokedAt?: string;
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
  admin?: {
    userId: string;
    role: "director" | "admin";
    email?: string;
  };
  readinessCheckedAt?: string;
  tour?: "completed" | "skipped";
  lastError?: string;
};

export const initialOnboardingState = (): OnboardingState => ({
  version: 1,
  step: "welcome",
});

export type OnboardingEvent =
  | { type: "begin_license" }
  | { type: "license_activated"; license: VerifiedLicense }
  | { type: "select_mode"; mode: DeploymentMode }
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
  | { type: "complete_tour" }
  | { type: "skip_tour" }
  | { type: "reset" };

export type TransitionFailure =
  | "invalid_transition"
  | "license_required"
  | "mode_required"
  | "wrong_mode"
  | "environment_required"
  | "admin_required";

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

  if (event.type === "select_mode") {
    if (current.step !== "license_activated" || !current.schoolId) {
      return transitionError("license_required");
    }
    return {
      ok: true,
      state: { ...current, step: "mode_selected", mode: event.mode, lastError: undefined },
    };
  }

  if (event.type === "local_server_verified") {
    if (current.step !== "mode_selected" || current.mode !== "local") {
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
    return {
      ok: true,
      state: { ...current, step: "admin_activated", admin: event.admin, lastError: undefined },
    };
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

  if (event.type === "complete_tour" || event.type === "skip_tour") {
    if (current.step !== "readiness_checked") return transitionError("invalid_transition");
    return {
      ok: true,
      state: {
        ...current,
        step: event.type === "complete_tour" ? "tour_completed" : "ready",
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
    typeof claims.schoolId === "string" &&
    claims.schoolId.length >= 2 &&
    typeof claims.schoolName === "string" &&
    claims.schoolName.trim().length >= 2 &&
    typeof claims.issuedAt === "string" &&
    typeof claims.expiresAt === "string" &&
    (claims.graceDays === undefined || claims.graceDays === LICENSE_GRACE_DAYS) &&
    (claims.revokedAt === undefined || typeof claims.revokedAt === "string")
  );
}

function parseIsoDate(value: string): number | null {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function licenseStatus(claims: LicenseClaims, now: number): LicenseStatus | null {
  const expiresAt = parseIsoDate(claims.expiresAt);
  const issuedAt = parseIsoDate(claims.issuedAt);
  if (
    expiresAt === null ||
    issuedAt === null ||
    expiresAt <= issuedAt ||
    issuedAt > now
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
  options: { expectedSchoolId?: string; now?: Date } = {}
): Promise<LicenseVerificationResult> {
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
  if (options.expectedSchoolId && claims.schoolId !== options.expectedSchoolId) {
    return { ok: false, error: "school_mismatch" };
  }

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
    const status = licenseStatus(claims, options.now?.getTime() ?? Date.now());
    if (!status) return { ok: false, error: "invalid_claims" };
    const fingerprint = encodeHex(
      new Uint8Array(await crypto.subtle.digest("SHA-256", asBufferSource(payloadBytes)))
    );
    return { ok: true, license: { claims, fingerprint, status } };
  } catch {
    return { ok: false, error: "verification_unavailable" };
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
  return Number(match[1]) === Number(expected[1]) && Number(match[2]) >= Number(expected[2]);
}

export async function probeLocalServer(
  baseUrl: string,
  expectedSchoolId: string,
  fetcher: typeof fetch = fetch
): Promise<LocalServerProbe> {
  let url: URL;
  try {
    url = new URL(baseUrl);
    if (url.protocol !== "https:") return { ok: false, error: "tls_required" };
    url.pathname = `${url.pathname.replace(/\/$/, "")}/.well-known/univia/health`;
    url.search = "";
    url.hash = "";
  } catch {
    return { ok: false, error: "invalid_url" };
  }

  let response: Response;
  try {
    response = await fetcher(url.toString(), { headers: { Accept: "application/json" } });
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
  fetcher: typeof fetch = fetch
): Promise<CloudProbe> {
  try {
    const response = await fetcher(endpoint, { headers: { Accept: "application/json" } });
    if (!response.ok) return { ok: false, error: "unreachable" };
    const body = (await response.json()) as { status?: unknown };
    if (body.status !== "ok") return { ok: false, error: "invalid_response" };
    return { ok: true, checkedAt: new Date().toISOString() };
  } catch {
    return { ok: false, error: "unreachable" };
  }
}

export type AuthenticatedAdmin =
  | { ok: true; userId: string; role: "director" | "admin"; email?: string }
  | { ok: false; error: "unauthenticated" | "unavailable" | "invalid_response" };

export async function probeAuthenticatedAdmin(
  endpoint = "/api/auth/context",
  fetcher: typeof fetch = fetch
): Promise<AuthenticatedAdmin> {
  try {
    const response = await fetcher(endpoint, { headers: { Accept: "application/json" } });
    if (response.status === 401) return { ok: false, error: "unauthenticated" };
    if (!response.ok) return { ok: false, error: "unavailable" };
    const body = (await response.json()) as {
      user?: { id?: unknown; email?: unknown };
      role?: unknown;
    };
    if (
      typeof body.user?.id !== "string" ||
      (body.role !== "director" && body.role !== "admin")
    ) {
      return { ok: false, error: "invalid_response" };
    }
    return {
      ok: true,
      userId: body.user.id,
      role: body.role,
      email: typeof body.user.email === "string" ? body.user.email : undefined,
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
      "mode_selected",
      "local_server_verified",
      "cloud_verified",
      "admin_activated",
      "readiness_checked",
      "tour_completed",
      "ready",
    ].includes(value)
  );
}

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
        if (!raw) return null;
        const value = JSON.parse(raw) as Record<string, unknown>;
        if (
          "licenseToken" in value ||
          "rawLicense" in value ||
          value.version !== 1 ||
          !isStep(value.step)
        ) {
          return null;
        }
        return value as unknown as OnboardingState;
      } catch {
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
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(safeState));
    },
    clear() {
      window.localStorage.removeItem(STORAGE_KEY);
    },
  };
}
