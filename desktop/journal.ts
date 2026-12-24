import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const SECRET_KEY = /password|passwd|pin|token|secret|license|licence|authorization|cookie/i;

function sanitize(value: unknown, depth = 0): unknown {
  if (depth > 3) return "[tronqué]";
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => sanitize(item, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SECRET_KEY.test(key) ? "[masqué]" : sanitize(item, depth + 1);
    }
    return out;
  }
  if (typeof value === "string") return value.slice(0, 500);
  return value;
}

/**
 * Journal d'observabilité local : JSONL append-only, rotation par taille,
 * secrets masqués. Ne contient jamais de licence, mot de passe ni jeton.
 */
export class LocalJournal {
  readonly filePath: string;
  private readonly maxBytes: number;
  private readonly keepFiles: number;

  constructor(dataDirectory: string, options: { maxBytes?: number; keepFiles?: number } = {}) {
    mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    this.filePath = join(dataDirectory, "journal.log");
    this.maxBytes = options.maxBytes ?? 1024 * 1024;
    this.keepFiles = options.keepFiles ?? 5;
  }

  private rotateIfNeeded() {
    try {
      if (!existsSync(this.filePath) || statSync(this.filePath).size < this.maxBytes) return;
      for (let index = this.keepFiles - 1; index >= 1; index -= 1) {
        const from = `${this.filePath}.${index}`;
        const to = `${this.filePath}.${index + 1}`;
        if (existsSync(from)) {
          if (index + 1 > this.keepFiles) rmSync(from, { force: true });
          else renameSync(from, to);
        }
      }
      renameSync(this.filePath, `${this.filePath}.1`);
    } catch {
      /* le journal ne doit jamais casser le service métier */
    }
  }

  log(level: "info" | "warn" | "error", event: string, details: Record<string, unknown> = {}) {
    try {
      this.rotateIfNeeded();
      const line = JSON.stringify({
        ts: new Date().toISOString(),
        level,
        event: event.slice(0, 100),
        details: sanitize(details),
      });
      appendFileSync(this.filePath, `${line}\n`, { mode: 0o600 });
    } catch {
      /* idem */
    }
  }

  info(event: string, details?: Record<string, unknown>) {
    this.log("info", event, details);
  }
  warn(event: string, details?: Record<string, unknown>) {
    this.log("warn", event, details);
  }
  error(event: string, details?: Record<string, unknown>) {
    this.log("error", event, details);
  }
}
