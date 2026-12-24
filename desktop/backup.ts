import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { LocalEventStore } from "./local-store.ts";

export type BackupResult = {
  file: string;
  integrity: string;
  pending: number;
  createdAt: string;
};

function verifyBackupFile(file: string, expectedSchoolId?: string) {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    const integrity = database.prepare("PRAGMA integrity_check").get() as {
      integrity_check?: string;
    };
    if (integrity.integrity_check !== "ok") {
      throw new Error(`backup_corrupt:${integrity.integrity_check ?? "unknown"}`);
    }
    const school = database
      .prepare("SELECT value FROM univia_local_meta WHERE key = 'school_id'")
      .get() as { value?: string } | undefined;
    if (expectedSchoolId && school?.value !== expectedSchoolId) {
      throw new Error("backup_school_mismatch");
    }
    const pending = database
      .prepare(
        "SELECT COUNT(*) AS c FROM univia_outbox WHERE acknowledged_at IS NULL AND dead_lettered_at IS NULL"
      )
      .get() as { c: number };
    return { integrity: "ok", pending: Number(pending.c), schoolId: school?.value ?? null };
  } finally {
    database.close();
  }
}

/** Sauvegarde cohérente (VACUUM INTO), vérifiée, rétention bornée. */
export function backupStore(
  store: LocalEventStore,
  backupDirectory: string,
  options: { now?: Date; retention?: number } = {}
): BackupResult {
  const now = options.now ?? new Date();
  const retention = options.retention ?? 30;
  mkdirSync(backupDirectory, { recursive: true, mode: 0o700 });
  const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const file = join(backupDirectory, `univia-sauvegarde-${stamp}.sqlite`);
  if (existsSync(file)) rmSync(file);
  store.vacuumInto(file);
  const verified = verifyBackupFile(file, store.schoolId);
  store.setMeta("last_backup_at", now.toISOString());
  const files = readdirSync(backupDirectory)
    .filter((name) => name.startsWith("univia-sauvegarde-") && name.endsWith(".sqlite"))
    .sort();
  for (const old of files.slice(0, Math.max(0, files.length - retention))) {
    rmSync(join(backupDirectory, old), { force: true });
  }
  return { file, integrity: verified.integrity, pending: verified.pending, createdAt: now.toISOString() };
}

/** Sauvegarde quotidienne : sautée si la dernière date de moins de 24 h. */
export function maybeDailyBackup(
  store: LocalEventStore,
  backupDirectory: string,
  now = new Date()
): { skipped: true; lastBackupAt: string } | ({ skipped: false } & BackupResult) {
  const last = store.getMeta("last_backup_at");
  if (last && now.getTime() - Date.parse(last) < 24 * 60 * 60 * 1000) {
    return { skipped: true, lastBackupAt: last };
  }
  return { skipped: false, ...backupStore(store, backupDirectory, { now }) };
}

/**
 * Restauration : le service doit être arrêté (store fermé). Vérifie la
 * sauvegarde, copie de sécurité de la base actuelle, remplacement, revérifie.
 * Refuse une sauvegarde d'une autre école.
 */
export function restoreBackupFile(input: {
  dataDirectory: string;
  backupFile: string;
  expectedSchoolId: string;
  now?: Date;
}): { restoredFrom: string; safetyCopy: string | null; pending: number } {
  const now = input.now ?? new Date();
  const verified = verifyBackupFile(input.backupFile, input.expectedSchoolId);
  mkdirSync(input.dataDirectory, { recursive: true, mode: 0o700 });
  const databasePath = join(input.dataDirectory, "univia.sqlite");
  let safetyCopy: string | null = null;
  if (existsSync(databasePath)) {
    safetyCopy = `${databasePath}.avant-restauration-${now
      .toISOString()
      .slice(0, 19)
      .replace(/[:T]/g, "-")}`;
    copyFileSync(databasePath, safetyCopy);
  }
  copyFileSync(input.backupFile, databasePath);
  for (const suffix of ["-wal", "-shm"]) {
    rmSync(`${databasePath}${suffix}`, { force: true });
  }
  const after = verifyBackupFile(databasePath, input.expectedSchoolId);
  return { restoredFrom: input.backupFile, safetyCopy, pending: after.pending ?? verified.pending };
}

export function listBackups(backupDirectory: string): string[] {
  if (!existsSync(backupDirectory)) return [];
  return readdirSync(backupDirectory)
    .filter((name) => name.startsWith("univia-sauvegarde-") && name.endsWith(".sqlite"))
    .sort()
    .reverse();
}
