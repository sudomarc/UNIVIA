import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type LocalEvent = {
  eventId: string;
  schoolId: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
};

export const LOCAL_SCHEMA_VERSION = 2;
export const MAX_EVENT_PAYLOAD_BYTES = 64 * 1024;
export const DEFAULT_MAX_SYNC_ATTEMPTS = 8;

function assertEvent(event: LocalEvent, schoolId: string): string {
  const payloadJson = JSON.stringify(event?.payload ?? null);
  if (
    !event ||
    event.schoolId !== schoolId ||
    !/^[A-Za-z0-9._:-]{8,200}$/.test(event.eventId) ||
    !/^[A-Za-z0-9._:-]{2,100}$/.test(event.type) ||
    !Number.isFinite(Date.parse(event.createdAt)) ||
    !event.payload ||
    typeof event.payload !== "object" ||
    Array.isArray(event.payload) ||
    Buffer.byteLength(payloadJson, "utf8") > MAX_EVENT_PAYLOAD_BYTES
  ) {
    throw new Error("local_event_invalid");
  }
  return payloadJson;
}

function eventHash(event: LocalEvent, payloadJson: string): string {
  return createHash("sha256")
    .update(`${event.schoolId}\n${event.type}\n${event.createdAt}\n${payloadJson}`)
    .digest("hex");
}

/**
 * Insère un événement dans l'outbox à l'intérieur d'une transaction déjà
 * ouverte par l'appelant (écriture métier + outbox atomiques).
 * Même eventId + même contenu = idempotent (false). Même eventId + contenu
 * différent = divergence détectée (throw), jamais ignorée en silence.
 */
export function enqueueWithin(
  database: DatabaseSync,
  schoolId: string,
  event: LocalEvent
): boolean {
  const payloadJson = assertEvent(event, schoolId);
  const hash = eventHash(event, payloadJson);
  const existing = database
    .prepare("SELECT payload_hash, payload_json, event_type, created_at, school_id FROM univia_outbox WHERE event_id = ?")
    .get(event.eventId) as
    | { payload_hash: string | null; payload_json: string; event_type: string; created_at: string; school_id: string }
    | undefined;
  if (existing) {
    const existingHash =
      existing.payload_hash ??
      eventHash(
        {
          eventId: event.eventId,
          schoolId: existing.school_id,
          type: existing.event_type,
          payload: JSON.parse(existing.payload_json) as Record<string, unknown>,
          createdAt: existing.created_at,
        },
        existing.payload_json
      );
    if (existingHash !== hash) throw new Error("local_event_conflict");
    return false;
  }
  const result = database
    .prepare(
      `INSERT INTO univia_outbox
         (event_id, school_id, event_type, payload_json, payload_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(event.eventId, event.schoolId, event.type, payloadJson, hash, event.createdAt);
  return Number(result.changes) === 1;
}

/**
 * Outbox locale durable (SQLite WAL, synchronous=FULL).
 * Source de vérité de l'école en mode local ; le cloud ne reçoit qu'une
 * projection lecture seule via cette file (voir sync-worker.ts).
 */
export class LocalEventStore {
  readonly schoolId: string;
  readonly installationId: string;
  readonly dataDirectory: string;
  readonly databasePath: string;
  private readonly database: DatabaseSync;
  private closed = false;
  private inTransaction = false;

  constructor(dataDirectory: string, schoolId: string, installationId = crypto.randomUUID()) {
    if (!schoolId.trim() || schoolId.length > 128) throw new Error("school_id_required");
    if (!installationId.trim() || installationId.length > 128) {
      throw new Error("installation_id_invalid");
    }
    mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    this.schoolId = schoolId;
    this.dataDirectory = dataDirectory;
    this.databasePath = join(dataDirectory, "univia.sqlite");
    this.database = new DatabaseSync(this.databasePath);
    try {
      this.database.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = FULL;
        PRAGMA foreign_keys = ON;
        PRAGMA busy_timeout = 5000;
        PRAGMA wal_autocheckpoint = 1000;
        CREATE TABLE IF NOT EXISTS univia_local_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS univia_outbox (
          event_id TEXT PRIMARY KEY,
          school_id TEXT NOT NULL,
          event_type TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          payload_hash TEXT,
          created_at TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          next_attempt_at TEXT,
          dead_lettered_at TEXT,
          acknowledged_at TEXT
        );
        CREATE INDEX IF NOT EXISTS univia_outbox_pending_idx
          ON univia_outbox (acknowledged_at, dead_lettered_at, next_attempt_at, created_at, event_id);
      `);
      this.migrate();
      const meta = this.database.prepare(
        "INSERT OR IGNORE INTO univia_local_meta (key, value) VALUES ('school_id', ?), ('installation_id', ?), ('schema_version', ?)"
      );
      meta.run(this.schoolId, installationId, String(LOCAL_SCHEMA_VERSION));
      const storedSchool = this.getMeta("school_id");
      if (storedSchool !== this.schoolId) throw new Error("school_mismatch");
      const storedInstallation = this.getMeta("installation_id");
      if (!storedInstallation) throw new Error("installation_id_unavailable");
      this.installationId = storedInstallation;
    } catch (cause) {
      try {
        this.database.close();
      } catch {
        /* déjà fermée */
      }
      throw cause;
    }
  }

  private migrate() {
    const columns = (
      this.database.prepare("PRAGMA table_info(univia_outbox)").all() as Array<{ name: string }>
    ).map((column) => column.name);
    for (const [name, type] of [
      ["payload_hash", "TEXT"],
      ["next_attempt_at", "TEXT"],
      ["dead_lettered_at", "TEXT"],
    ] as const) {
      if (!columns.includes(name)) {
        this.database.exec(`ALTER TABLE univia_outbox ADD COLUMN ${name} ${type}`);
      }
    }
  }

  private assertOpen() {
    if (this.closed) throw new Error("local_store_closed");
  }

  getMeta(key: string): string | null {
    this.assertOpen();
    const row = this.database
      .prepare("SELECT value FROM univia_local_meta WHERE key = ?")
      .get(key) as { value?: unknown } | undefined;
    return typeof row?.value === "string" ? row.value : null;
  }

  setMeta(key: string, value: string) {
    this.assertOpen();
    this.database
      .prepare(
        "INSERT INTO univia_local_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      )
      .run(key, value);
  }

  /**
   * Transaction métier + outbox : le callback reçoit la base et doit utiliser
   * enqueueWithin() pour l'événement de sync. Tout ou rien.
   */
  transaction<T>(work: (database: DatabaseSync) => T): T {
    this.assertOpen();
    if (this.inTransaction) throw new Error("local_transaction_nested");
    this.database.exec("BEGIN IMMEDIATE");
    this.inTransaction = true;
    try {
      const result = work(this.database);
      this.database.exec("COMMIT");
      return result;
    } catch (cause) {
      try {
        this.database.exec("ROLLBACK");
      } catch {
        /* transaction déjà terminée */
      }
      throw cause;
    } finally {
      this.inTransaction = false;
    }
  }

  /** Accès base pour les modules locaux (auth, métier) du même processus. */
  withDatabase<T>(work: (database: DatabaseSync) => T): T {
    this.assertOpen();
    return work(this.database);
  }

  enqueue(event: LocalEvent): boolean {
    return this.transaction((database) => enqueueWithin(database, this.schoolId, event));
  }

  /**
   * Événements dus (pas en backoff, pas en dead-letter). Un payload corrompu
   * est mis en dead-letter et ne bloque plus jamais le reste de la file.
   */
  pending(limit = 100, now = new Date()): LocalEvent[] {
    this.assertOpen();
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
      throw new Error("outbox_limit_invalid");
    }
    const events: LocalEvent[] = [];
    const seen = new Set<string>();
    while (events.length < limit) {
      const exclude = seen.size
        ? `AND event_id NOT IN (${[...seen].map(() => "?").join(",")})`
        : "";
      const rows = this.database
        .prepare(
          `SELECT event_id, school_id, event_type, payload_json, created_at
           FROM univia_outbox
           WHERE acknowledged_at IS NULL AND dead_lettered_at IS NULL
             AND (next_attempt_at IS NULL OR next_attempt_at <= ?) ${exclude}
           ORDER BY created_at ASC, event_id ASC
           LIMIT ?`
        )
        .all(now.toISOString(), ...seen, limit - events.length) as Array<{
        event_id: string;
        school_id: string;
        event_type: string;
        payload_json: string;
        created_at: string;
      }>;
      if (rows.length === 0) break;
      let quarantined = 0;
      for (const row of rows) {
        seen.add(row.event_id);
        try {
          const payload = JSON.parse(row.payload_json) as unknown;
          if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
            throw new Error("payload_not_object");
          }
          events.push({
            eventId: row.event_id,
            schoolId: row.school_id,
            type: row.event_type,
            payload: payload as Record<string, unknown>,
            createdAt: row.created_at,
          });
        } catch {
          quarantined += 1;
          this.database
            .prepare(
              `UPDATE univia_outbox
               SET dead_lettered_at = ?, last_error = 'corrupt_payload'
               WHERE event_id = ? AND acknowledged_at IS NULL`
            )
            .run(now.toISOString(), row.event_id);
        }
      }
      if (quarantined === 0) break;
    }
    return events;
  }

  /** Restant réel (non accusé, hors dead-letter), jamais plafonné au lot. */
  pendingCount(): number {
    this.assertOpen();
    const row = this.database
      .prepare(
        `SELECT COUNT(*) AS c FROM univia_outbox
         WHERE acknowledged_at IS NULL AND dead_lettered_at IS NULL AND school_id = ?`
      )
      .get(this.schoolId) as { c: number };
    return Number(row.c);
  }

  deadLetterCount(): number {
    this.assertOpen();
    const row = this.database
      .prepare(
        `SELECT COUNT(*) AS c FROM univia_outbox
         WHERE dead_lettered_at IS NOT NULL AND acknowledged_at IS NULL AND school_id = ?`
      )
      .get(this.schoolId) as { c: number };
    return Number(row.c);
  }

  stats() {
    this.assertOpen();
    const integrity = this.database.prepare("PRAGMA quick_check").get() as
      | { quick_check?: string }
      | undefined;
    return {
      schemaVersion: Number(this.getMeta("schema_version") ?? LOCAL_SCHEMA_VERSION),
      integrity: integrity?.quick_check ?? "unknown",
      pending: this.pendingCount(),
      deadLetter: this.deadLetterCount(),
      lastSyncAt: this.getMeta("last_sync_at"),
      lastBackupAt: this.getMeta("last_backup_at"),
    };
  }

  /**
   * Échec de sync : tentative comptée, backoff exponentiel plafonné,
   * dead-letter après maxAttempts (visible, jamais supprimé en silence).
   */
  recordFailure(
    eventIds: string[],
    error: string,
    options: { now?: Date; maxAttempts?: number; baseDelayMs?: number } = {}
  ) {
    if (eventIds.length === 0) return;
    const now = options.now ?? new Date();
    const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_SYNC_ATTEMPTS;
    const baseDelayMs = options.baseDelayMs ?? 30_000;
    this.transaction((database) => {
      const select = database.prepare(
        "SELECT attempts FROM univia_outbox WHERE event_id = ? AND school_id = ? AND acknowledged_at IS NULL AND dead_lettered_at IS NULL"
      );
      const update = database.prepare(
        `UPDATE univia_outbox
         SET attempts = attempts + 1, last_error = ?, next_attempt_at = ?, dead_lettered_at = ?
         WHERE event_id = ? AND school_id = ? AND acknowledged_at IS NULL AND dead_lettered_at IS NULL`
      );
      for (const eventId of new Set(eventIds)) {
        const row = select.get(eventId, this.schoolId) as { attempts: number } | undefined;
        if (!row) continue;
        const attempts = Number(row.attempts) + 1;
        const dead = attempts >= maxAttempts;
        const delay = Math.min(baseDelayMs * 2 ** (attempts - 1), 60 * 60 * 1000);
        update.run(
          error.slice(0, 200),
          dead ? null : new Date(now.getTime() + delay).toISOString(),
          dead ? now.toISOString() : null,
          eventId,
          this.schoolId
        );
      }
    });
  }

  recordAttempt(eventIds: string[], error: string | null = null) {
    if (error) {
      this.recordFailure(eventIds, error);
      return;
    }
    if (eventIds.length === 0) return;
    this.transaction((database) => {
      const update = database.prepare(
        `UPDATE univia_outbox SET attempts = attempts + 1
         WHERE event_id = ? AND school_id = ? AND acknowledged_at IS NULL`
      );
      for (const eventId of new Set(eventIds)) update.run(eventId, this.schoolId);
    });
  }

  /** Accusé + comptage de tentative dans une seule transaction. */
  acknowledgeAttempt(acceptedIds: string[], attemptedIds: string[], now = new Date()) {
    this.transaction((database) => {
      const attempt = database.prepare(
        `UPDATE univia_outbox SET attempts = attempts + 1
         WHERE event_id = ? AND school_id = ? AND acknowledged_at IS NULL AND dead_lettered_at IS NULL`
      );
      for (const eventId of new Set(attemptedIds)) attempt.run(eventId, this.schoolId);
      const ack = database.prepare(
        `UPDATE univia_outbox
         SET acknowledged_at = ?, last_error = NULL, next_attempt_at = NULL
         WHERE event_id = ? AND school_id = ? AND acknowledged_at IS NULL AND dead_lettered_at IS NULL`
      );
      for (const eventId of new Set(acceptedIds)) {
        ack.run(now.toISOString(), eventId, this.schoolId);
      }
      if (acceptedIds.length > 0) {
        database
          .prepare(
            "INSERT INTO univia_local_meta (key, value) VALUES ('last_sync_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
          )
          .run(now.toISOString());
      }
    });
  }

  acknowledge(eventIds: string[]) {
    this.acknowledgeAttempt(eventIds, []);
  }

  vacuumInto(filePath: string) {
    this.assertOpen();
    this.database.exec(`VACUUM INTO '${filePath.replace(/'/g, "''")}'`);
  }

  checkpoint() {
    this.assertOpen();
    this.database.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  }

  close() {
    if (!this.closed) {
      try {
        this.database.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      } catch {
        /* fermeture malgré tout */
      }
      this.database.close();
      this.closed = true;
    }
  }
}
