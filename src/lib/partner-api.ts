/**
 * API partenaires et webhooks (#435) : socle contrôlé, dormant par défaut.
 *
 * Clés machine-à-machine limitées à un établissement et à des scopes
 * minimaux, stockées hachées (jamais en clair). Webhooks signés HMAC,
 * idempotents, rejouables de façon contrôlée. Aucun connecteur (LMS,
 * paiement, SMS) n'est présenté comme disponible sans cas d'usage,
 * propriétaire, contrat de données et test sandbox — Moodle reste à
 * évaluer, aucune API marchande n'est supposée exister.
 */

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

export const PARTNER_SCOPES = [
  "students:read",
  "enrollments:read",
  "attendance:read",
  "catalogue:read",
  "webhooks:manage",
] as const;
export type PartnerScope = (typeof PARTNER_SCOPES)[number];

export function validatePartnerScopes(
  scopes: readonly string[]
): { ok: true; value: PartnerScope[] } | { ok: false; error: string } {
  const unique = [...new Set(scopes)];
  if (unique.length === 0 || unique.length > PARTNER_SCOPES.length) {
    return { ok: false, error: "scopes_invalides" };
  }
  if (unique.some((s) => !(PARTNER_SCOPES as readonly string[]).includes(s))) {
    return { ok: false, error: "scope_non_catalogue" };
  }
  return { ok: true, value: unique as PartnerScope[] };
}

/** Préfixe public d'identification ; le secret complet n'est montré qu'une fois. */
export function partnerKeyPrefix(secret: string): string {
  return secret.slice(0, 12);
}

export function hashPartnerSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

export type PartnerKeyRecord = {
  school_id: string;
  scopes: readonly string[];
  status: "active" | "revoked";
  expires_at: string | null;
};

/** Une clé ne vaut que pour son établissement, ses scopes, sa fenêtre. */
export function partnerKeyAuthorized(
  key: PartnerKeyRecord,
  schoolId: string,
  scope: PartnerScope,
  nowIso: string
): boolean {
  if (key.status !== "active") return false;
  if (key.school_id !== schoolId) return false;
  if (!key.scopes.includes(scope)) return false;
  if (key.expires_at && key.expires_at <= nowIso) return false;
  return true;
}

const PRIVATE_HOST =
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[::1\]|0\.)/i;

function isSharedIpv4Host(hostname: string): boolean {
  if (isIP(hostname) !== 4) return false;
  const [firstOctet, secondOctet] = hostname.split(".").map(Number);
  // RFC 6598 shared address space is not globally reachable.
  return firstOctet === 100 && secondOctet >= 64 && secondOctet <= 127;
}

const LOCAL_ONLY_HOST_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".lan",
  ".home.arpa",
] as const;

/**
 * Endpoint webhook HTTPS uniquement : refuse les adresses privées reconnues
 * et les noms réservés aux réseaux locaux. Cela ne remplace pas une validation
 * DNS au moment d'une future livraison.
 */
export function isSafeWebhookUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  const hostname = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (PRIVATE_HOST.test(hostname)) return false;
  if (isSharedIpv4Host(hostname)) return false;
  if (LOCAL_ONLY_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    return false;
  }
  if (!hostname.includes(".")) return false;
  return true;
}

export type WebhookEnvelope = {
  id: string;
  type: string;
  school_id: string;
  occurred_at: string;
  data: Record<string, string>;
};

/** Signature HMAC-SHA256 horodatée : `t=<unix>,v1=<hex>`. */
export function signWebhook(
  secret: string,
  timestampSeconds: number,
  body: string
): string {
  const signature = createHmac("sha256", secret)
    .update(`${timestampSeconds}.${body}`, "utf8")
    .digest("hex");
  return `t=${timestampSeconds},v1=${signature}`;
}

export function verifyWebhookSignature(
  secret: string,
  header: string,
  body: string,
  nowSeconds: number,
  toleranceSeconds = 300
): boolean {
  const match = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header.trim());
  if (!match) return false;
  const timestamp = Number(match[1]);
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${body}`, "utf8")
    .digest();
  const provided = Buffer.from(match[2], "hex");
  return (
    provided.length === expected.length && timingSafeEqual(provided, expected)
  );
}

export const MAX_WEBHOOK_ATTEMPTS = 5;

/** Backoff exponentiel plafonné ; null = abandon journalisé. */
export function webhookRetryDelaySeconds(attempt: number): number | null {
  if (attempt < 1 || attempt >= MAX_WEBHOOK_ATTEMPTS) return null;
  return Math.min(3600, 30 * 2 ** (attempt - 1));
}

export type IntegrationContract = {
  name: string;
  use_case: string;
  owner: string;
  data_contract: string;
  disable_criteria: string;
  sandbox_tested: boolean;
};

/**
 * Une intégration n'est activable qu'avec cas d'usage, propriétaire,
 * contrat de données, critères de désactivation et test sandbox.
 */
export function integrationActivatable(
  contract: Partial<IntegrationContract>
): { ok: true } | { ok: false; error: string } {
  const required = [
    "name",
    "use_case",
    "owner",
    "data_contract",
    "disable_criteria",
  ] as const;
  for (const field of required) {
    const value = contract[field];
    if (typeof value !== "string" || value.trim().length < 3) {
      return { ok: false, error: `contrat_incomplet:${field}` };
    }
  }
  if (contract.sandbox_tested !== true) {
    return { ok: false, error: "sandbox_non_teste" };
  }
  return { ok: true };
}

/**
 * Correspondance LMS : aucune fusion automatique de personnes ambiguës.
 * Un identifiant externe déjà lié à un autre utilisateur est un conflit
 * à arbitrer, jamais un écrasement.
 */
export function checkExternalMapping(
  existing: ReadonlyMap<string, string>,
  externalId: string,
  userId: string
): "create" | "same" | "conflict" {
  const linked = existing.get(externalId);
  if (!linked) return "create";
  return linked === userId ? "same" : "conflict";
}

/**
 * Endpoints de lecture partenaires scopés (#435) : une ressource = un
 * scope, projection liste blanche minimale, tenant toujours dérivé de
 * la clé (jamais d'un paramètre client). Lecture seule ; les webhooks
 * restent dormants désactivés par défaut.
 */
export const PARTNER_READ_RESOURCES = {
  students: {
    scope: "students:read",
    table: "students",
    columns: "id,nom,prenom,classe_id",
    orderBy: "nom",
  },
  enrollments: {
    scope: "enrollments:read",
    table: "administrative_enrollments",
    columns: "id,student_id,program_id,academic_year_id,enrollment_number,status",
    orderBy: "enrollment_number",
  },
  attendance: {
    scope: "attendance:read",
    table: "attendance",
    columns: "id,student_id,course_id,scanned_at,statut,source",
    orderBy: "scanned_at",
  },
  catalogue: {
    scope: "catalogue:read",
    table: "programs",
    columns: "id,code,name,degree_type,is_active",
    orderBy: "code",
  },
} as const satisfies Record<
  string,
  { scope: PartnerScope; table: string; columns: string; orderBy: string }
>;

export type PartnerReadResource = keyof typeof PARTNER_READ_RESOURCES;

export function partnerReadResource(
  resource: string
): (typeof PARTNER_READ_RESOURCES)[PartnerReadResource] | null {
  return resource in PARTNER_READ_RESOURCES
    ? PARTNER_READ_RESOURCES[resource as PartnerReadResource]
    : null;
}

/** Secret Bearer partenaire : format strict, jamais journalisé. */
export function parsePartnerBearer(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer (univia_[A-Za-z0-9_-]{20,200})$/.exec(header.trim());
  return match ? match[1] : null;
}
