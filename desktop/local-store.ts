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

function assertEvent(event: LocalEvent, schoolId: string) {
  if (
    event.schoolId !== schoolId ||
    !/^[A-Za-z0-9._:-]{8,200}$/.test(event.eventId) ||
    !/^[A-Za-z0-9._:-]{2,100}$/.test(event.type) ||
    !Number.isFinite(Date.parse(event.createdAt)) ||
    !event.payload ||
    Array.isArray(event.payload)
  ) {
    throw new Error("local_event_invalid");
  }
}

/**
 * Outbox locale durable.
 *
 * L'événement métier et son entrée d'outbox doivent être créés dans la même
 * transaction par le service métier. Ce composant fournit la partie outbox ;
 * il ne décide jamais de la vérité métier ni de la résolution d'un conflit.
 */
export class LocalEventStore {
  readonly schoolId: string;
  readonly installationId: string;
  private readonly database: DatabaseSync;
  private closed = false;

  constructor(dataDirectory: string, schoolId: string, installationId = crypto.randomUUID()) {
    if (!schoolId.trim()) throw new Error("school_id_required");
    mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    this.schoolId = schoolId;
    this.database = new DatabaseSync(join(dataDirectory, "univia.sqlite"));
    this.database.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS univia_local_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS univia_outbox (
        event_id TEXT PRIMARY KEY,
        school_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        acknowledged_at TEXT
      );
      CREATE INDEX IF NOT EXISTS univia_outbox_pending_idx
        ON univia_outbox (acknowledged_at, created_at, event_id);
    `);
    const meta = this.database.prepare(
      "INSERT OR IGNORE INTO univia_local_meta (key, value) VALUES ('school_id', ?), ('installation_id', ?)"
    );
    meta.run(this.schoolId, installationId);
    const storedSchool = this.database
      .prepare("SELECT value FROM univia_local_meta WHERE key = 'school_id'")
      .get() as { value?: unknown } | undefined;
    if (storedSchool?.value !== this.schoolId) {
      this.database.close();
      throw new Error("school_mismatch");
    }
    const storedInstallation = this.database
      .prepare("SELECT value FROM univia_local_meta WHERE key = 'installation_id'")
      .get() as { value?: unknown } | undefined;
    if (typeof storedInstallation?.value !== "string") throw new Error("installation_id_unavailable");
    this.installationId = storedInstallation.value;
  }

  enqueue(event: LocalEvent): boolean {
    assertEvent(event, this.schoolId);
    const result = this.database
      .prepare(`
        INSERT OR IGNORE INTO univia_outbox
          (event_id, school_id, event_type, payload_json, created_at)
        VALUES (?, ?, ?, ?, ?)
      `)
      .run(
        event.eventId,
        event.schoolId,
        event.type,
        JSON.stringify(event.payload),
        event.createdAt
      );
    return Number(result.changes) === 1;
  }

  pending(limit = 100): LocalEvent[] {
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
      throw new Error("outbox_limit_invalid");
    }
    const rows = this.database
      .prepare(`
        SELECT event_id, school_id, event_type, payload_json, created_at
        FROM univia_outbox
        WHERE acknowledged_at IS NULL
        ORDER BY created_at ASC, event_id ASC
        LIMIT ?
      `)
      .all(limit) as Array<{
      event_id: string;
      school_id: string;
      event_type: string;
      payload_json: string;
      created_at: string;
    }>;
    return rows.map((row) => ({
      eventId: row.event_id,
      schoolId: row.school_id,
      type: row.event_type,
      payload: JSON.parse(row.payload_json) as Record<string, unknown>,
      createdAt: row.created_at,
    }));
  }

  recordAttempt(eventIds: string[], error: string | null = null) {
    if (eventIds.length === 0) return;
    const update = this.database.prepare(`
      UPDATE univia_outbox
      SET attempts = attempts + 1, last_error = ?
      WHERE event_id = ? AND school_id = ? AND acknowledged_at IS NULL
    `);
    this.database.exec("BEGIN IMMEDIATE");
    try {
      for (const eventId of eventIds) update.run(error, eventId, this.schoolId);
      this.database.exec("COMMIT");
    } catch (cause) {
      this.database.exec("ROLLBACK");
      throw cause;
    }
  }

  acknowledge(eventIds: string[]) {
    if (eventIds.length === 0) return;
    const update = this.database.prepare(`
      UPDATE univia_outbox
      SET acknowledged_at = ?, last_error = NULL
      WHERE event_id = ? AND school_id = ? AND acknowledged_at IS NULL
    `);
    const acknowledgedAt = new Date().toISOString();
    this.database.exec("BEGIN IMMEDIATE");
    try {
      for (const eventId of eventIds) update.run(acknowledgedAt, eventId, this.schoolId);
      this.database.exec("COMMIT");
    } catch (cause) {
      this.database.exec("ROLLBACK");
      throw cause;
    }
  }

  close() {
    if (!this.closed) {
      this.database.close();
      this.closed = true;
    }
  }
}
