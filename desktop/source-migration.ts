import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { backupStore, restoreBackupFile } from "./backup.ts";
import type { LocalEventStore } from "./local-store.ts";

/**
 * Migration explicite entre sources de vérité (#639).
 *
 * Aucune bascule automatique Cloud/Local, y compris en panne réseau.
 * Changer de source exige : un paquet de migration exporté (sauvegarde
 * SQLite vérifiée + manifeste signé par empreinte SHA-256), sa
 * vérification (école, intégrité, empreinte, schéma), une confirmation
 * explicite de la Direction et un plan de retour (copie de sécurité
 * avant import). Ce module produit et vérifie ces paquets ; l'import
 * dans le Cloud reste une opération d'administration Production séparée.
 */
export type SourceMigrationManifest = {
  version: 1;
  kind: "univia-source-migration";
  schoolId: string;
  installationId: string;
  schemaVersion: number;
  createdAt: string;
  backupFile: string;
  backupSha256: string;
  pendingSync: number;
  integrity: string;
};

export type SourceMigrationBundle = {
  manifest: SourceMigrationManifest;
  manifestFile: string;
  backupFile: string;
};

function sha256File(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

export function exportSourceMigration(
  store: LocalEventStore,
  backupDirectory: string,
  now = new Date()
): SourceMigrationBundle {
  const backup = backupStore(store, backupDirectory, { now });
  const manifest: SourceMigrationManifest = {
    version: 1,
    kind: "univia-source-migration",
    schoolId: store.schoolId,
    installationId: store.installationId,
    schemaVersion: store.stats().schemaVersion,
    createdAt: now.toISOString(),
    backupFile: basename(backup.file),
    backupSha256: sha256File(backup.file),
    pendingSync: backup.pending,
    integrity: backup.integrity,
  };
  const manifestFile = join(
    backupDirectory,
    `univia-migration-${now.toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`
  );
  writeFileSync(manifestFile, JSON.stringify(manifest, null, 2), { mode: 0o600 });
  return { manifest, manifestFile, backupFile: backup.file };
}

export function verifySourceMigration(
  manifestFile: string,
  expectedSchoolId: string
): { manifest: SourceMigrationManifest; backupFile: string } {
  if (!existsSync(manifestFile)) throw new Error("migration_manifest_missing");
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as SourceMigrationManifest;
  if (
    manifest?.version !== 1 ||
    manifest?.kind !== "univia-source-migration" ||
    typeof manifest.schoolId !== "string" ||
    typeof manifest.backupFile !== "string" ||
    basename(manifest.backupFile) !== manifest.backupFile ||
    typeof manifest.backupSha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(manifest.backupSha256) ||
    manifest.integrity !== "ok" ||
    !Number.isFinite(Date.parse(manifest.createdAt))
  ) {
    throw new Error("migration_manifest_invalid");
  }
  if (manifest.schoolId !== expectedSchoolId) {
    throw new Error("migration_school_mismatch");
  }
  const backupFile = join(manifestFile, "..", manifest.backupFile);
  if (!existsSync(backupFile)) throw new Error("migration_backup_missing");
  if (sha256File(backupFile) !== manifest.backupSha256) {
    throw new Error("migration_backup_tampered");
  }
  return { manifest, backupFile };
}

/**
 * Import local explicite : le service cible doit être arrêté (store
 * fermé), le paquet vérifié, et la copie de sécurité de la base actuelle
 * est créée avant remplacement (plan de retour). Confirmation Direction
 * exigée par l'appelant — jamais automatique.
 */
export function importSourceMigration(input: {
  manifestFile: string;
  dataDirectory: string;
  expectedSchoolId: string;
  confirmedByDirection: boolean;
  now?: Date;
}): { restoredFrom: string; safetyCopy: string | null; pending: number; manifest: SourceMigrationManifest } {
  if (!input.confirmedByDirection) throw new Error("migration_confirmation_required");
  const { manifest, backupFile } = verifySourceMigration(
    input.manifestFile,
    input.expectedSchoolId
  );
  mkdirSync(input.dataDirectory, { recursive: true, mode: 0o700 });
  const restored = restoreBackupFile({
    dataDirectory: input.dataDirectory,
    backupFile,
    expectedSchoolId: input.expectedSchoolId,
    now: input.now,
  });
  return { ...restored, manifest };
}
