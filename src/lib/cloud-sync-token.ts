import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Jeton de synchronisation par école (#644).
 *
 * Format : `univia_sync_<tokenId>.<secret>` — `tokenId` public (recherche),
 * secret aléatoire 256 bits montré une seule fois à l'émission. Le cloud ne
 * conserve qu'un hash salé SHA-256 (le secret est à haute entropie, pas un
 * mot de passe humain) ; le jeton en clair n'est jamais renvoyé, journalisé
 * ni stocké côté cloud. Aucune clé Supabase n'est embarquée côté école :
 * ce jeton ne donne accès qu'à l'endpoint d'ingestion de sa propre école.
 */
export const SYNC_TOKEN_PREFIX = "univia_sync_";
export const SYNC_INGEST_PATH = "/api/cloud-sync/ingest";
export const SYNC_INGEST_OFFICIAL_URL =
  "https://univiaschool.vercel.app/api/cloud-sync/ingest";
export const SYNC_TOKEN_DEFAULT_TTL_DAYS = 365;
export const SYNC_TOKEN_MAX_TTL_DAYS = 400;

const TOKEN_PATTERN = /^univia_sync_([a-f0-9]{16})\.([A-Za-z0-9_-]{43})$/;
export const SCHOOL_ID_PATTERN = /^[A-Za-z0-9._:-]{2,128}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type IssuedSyncToken = {
  /** Jeton complet, à montrer une seule fois puis oublier côté cloud. */
  token: string;
  tokenId: string;
  salt: string;
  hash: string;
};

export function hashSyncTokenSecret(secret: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${secret}`).digest("hex");
}

export function issueSyncToken(): IssuedSyncToken {
  const tokenId = randomBytes(8).toString("hex");
  const secret = randomBytes(32).toString("base64url");
  const salt = randomBytes(16).toString("hex");
  return {
    token: `${SYNC_TOKEN_PREFIX}${tokenId}.${secret}`,
    tokenId,
    salt,
    hash: hashSyncTokenSecret(secret, salt),
  };
}

export function parseSyncToken(
  token: string | null | undefined
): { tokenId: string; secret: string } | null {
  if (typeof token !== "string") return null;
  const match = TOKEN_PATTERN.exec(token.trim());
  if (!match) return null;
  return { tokenId: match[1], secret: match[2] };
}

export type SyncTokenRecord = {
  school_id: string;
  token_salt: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
};

/**
 * Vérification complète : hash en temps constant, liaison stricte à
 * l'école déclarée, expiration et révocation. Toute erreur est générique
 * côté endpoint (pas d'oracle entre jeton inconnu/révoqué/autre école).
 */
export function verifySyncToken(
  presented: string | null | undefined,
  record: SyncTokenRecord | null | undefined,
  declaredSchoolId: unknown,
  now: Date = new Date()
): boolean {
  const parsed = parseSyncToken(presented);
  if (!parsed || !record) return false;
  if (typeof declaredSchoolId !== "string" || declaredSchoolId !== record.school_id) {
    return false;
  }
  if (record.revoked_at) return false;
  const expiresAt = Date.parse(record.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime()) return false;
  const candidate = Buffer.from(hashSyncTokenSecret(parsed.secret, record.token_salt), "hex");
  const expected = Buffer.from(record.token_hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

export type IngestionEvent = {
  eventId: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
};

export type IngestionProjectionStudent = {
  studentId: string;
  name: string;
  className: string;
  feesDue: number;
  feesPaid: number;
  balanceDue: number;
  grades: Array<{ subject: string; score: number }>;
};

export type IngestionPayload = {
  schoolId: string;
  events: IngestionEvent[];
  projection: IngestionProjectionStudent[];
};

export const INGESTION_MAX_EVENTS = 100;
export const INGESTION_MAX_PROJECTION = 5000;
export const INGESTION_MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_EVENT_PAYLOAD_BYTES = 64 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function boundedString(value: unknown, min: number, max: number): value is string {
  return typeof value === "string" && value.length >= min && value.length <= max;
}

function boundedAmount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    Math.abs(value) <= 1_000_000_000_000
  );
}

/**
 * Validation stricte du corps d'ingestion avant tout appel base : bornes,
 * types, UUID d'événements uniques, aucun champ tenant libre autre que
 * `schoolId` (lié au jeton par verifySyncToken). Le cloud reste une
 * projection lecture seule : rien ici ne repart vers l'école.
 */
export function validateIngestionPayload(
  body: unknown,
  now: Date = new Date()
): { ok: true; value: IngestionPayload } | { ok: false; error: string } {
  if (!isRecord(body)) return { ok: false, error: "corps_invalide" };
  if (!boundedString(body.schoolId, 2, 128) || !SCHOOL_ID_PATTERN.test(body.schoolId)) {
    return { ok: false, error: "ecole_invalide" };
  }
  const rawEvents = body.events ?? [];
  const rawProjection = body.projection ?? [];
  if (!Array.isArray(rawEvents) || rawEvents.length > INGESTION_MAX_EVENTS) {
    return { ok: false, error: "evenements_invalides" };
  }
  if (!Array.isArray(rawProjection) || rawProjection.length > INGESTION_MAX_PROJECTION) {
    return { ok: false, error: "projection_invalide" };
  }
  const events: IngestionEvent[] = [];
  const seen = new Set<string>();
  for (const raw of rawEvents) {
    if (!isRecord(raw)) return { ok: false, error: "evenements_invalides" };
    if (!boundedString(raw.eventId, 36, 36) || !UUID_PATTERN.test(raw.eventId)) {
      return { ok: false, error: "evenements_invalides" };
    }
    if (seen.has(raw.eventId)) return { ok: false, error: "evenements_invalides" };
    seen.add(raw.eventId);
    if (!boundedString(raw.type, 2, 100) || !/^[A-Za-z0-9._:-]+$/.test(raw.type)) {
      return { ok: false, error: "evenements_invalides" };
    }
    if (!isRecord(raw.payload)) return { ok: false, error: "evenements_invalides" };
    if (Buffer.byteLength(JSON.stringify(raw.payload), "utf8") > MAX_EVENT_PAYLOAD_BYTES) {
      return { ok: false, error: "evenements_invalides" };
    }
    const createdAt =
      typeof raw.createdAt === "string" ? Date.parse(raw.createdAt) : NaN;
    if (
      !Number.isFinite(createdAt) ||
      createdAt > now.getTime() + 24 * 60 * 60 * 1000 ||
      createdAt < now.getTime() - 5 * 365 * 24 * 60 * 60 * 1000
    ) {
      return { ok: false, error: "evenements_invalides" };
    }
    events.push({
      eventId: raw.eventId,
      type: raw.type,
      payload: raw.payload,
      createdAt: raw.createdAt as string,
    });
  }
  const projection: IngestionProjectionStudent[] = [];
  for (const raw of rawProjection) {
    if (!isRecord(raw)) return { ok: false, error: "projection_invalide" };
    if (
      !boundedString(raw.studentId, 1, 128) ||
      !boundedString(raw.name, 1, 200) ||
      !boundedString(raw.className, 0, 200) ||
      !boundedAmount(raw.feesDue) ||
      !boundedAmount(raw.feesPaid) ||
      !boundedAmount(raw.balanceDue)
    ) {
      return { ok: false, error: "projection_invalide" };
    }
    const rawGrades = raw.grades ?? [];
    if (!Array.isArray(rawGrades) || rawGrades.length > 200) {
      return { ok: false, error: "projection_invalide" };
    }
    const grades: Array<{ subject: string; score: number }> = [];
    for (const grade of rawGrades) {
      if (
        !isRecord(grade) ||
        !boundedString(grade.subject, 1, 200) ||
        typeof grade.score !== "number" ||
        !Number.isFinite(grade.score) ||
        grade.score < 0 ||
        grade.score > 1000
      ) {
        return { ok: false, error: "projection_invalide" };
      }
      grades.push({ subject: grade.subject, score: grade.score });
    }
    projection.push({
      studentId: raw.studentId,
      name: raw.name,
      className: raw.className,
      feesDue: raw.feesDue,
      feesPaid: raw.feesPaid,
      balanceDue: raw.balanceDue,
      grades,
    });
  }
  return { ok: true, value: { schoolId: body.schoolId, events, projection } };
}
