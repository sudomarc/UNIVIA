import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { applyLocalInstallConfig, parseLocalInstallConfig } from "../desktop/local-config.ts";
import { LocalEventStore } from "../desktop/local-store.ts";
import {
  exportSourceMigration,
  importSourceMigration,
  verifySourceMigration,
} from "../desktop/source-migration.ts";

test("#639 configuration fichier du service autonome : install.json sans session", () => {
  const directory = mkdtempSync(join(tmpdir(), "univia-service-config-"));
  try {
    const configPath = join(directory, "install.json");
    writeFileSync(
      configPath,
      JSON.stringify({
        schoolId: "school-alpha",
        schoolName: "Alpha Synthétique",
        licenseToken: "UNIVIA1.payload.signature",
        revocationListToken: "UNIVIA-REV1.payload.signature",
        setupToken: "a".repeat(32),
        installationId: "install-1",
        host: "univia.alpha.local",
        pfxFile: "C:\\ProgramData\\Carbone\\UNIVIA\\tls\\server.pfx",
        pfxPassphrase: "phrase-synthetique",
        caFile: "C:\\ProgramData\\Carbone\\UNIVIA\\tls\\root.cer",
        cloudSchoolToken: `univia_sync_0123456789abcdef.${"A".repeat(43)}`,
      })
    );
    const env: Record<string, string | undefined> = {};
    const config = applyLocalInstallConfig(configPath, env);
    assert.equal(config.schoolId, "school-alpha");
    assert.equal(env.UNIVIA_LOCAL_DATA_DIR, join(directory, "data"));
    assert.equal(env.UNIVIA_SCHOOL_ID, "school-alpha");
    assert.equal(env.UNIVIA_TLS_PFX_FILE, config.pfxFile);
    // Une variable explicite garde priorité sur le fichier.
    const env2: Record<string, string | undefined> = { UNIVIA_SCHOOL_ID: "school-beta" };
    applyLocalInstallConfig(configPath, env2);
    assert.equal(env2.UNIVIA_SCHOOL_ID, "school-beta");
    assert.throws(() => parseLocalInstallConfig({ schoolId: "x" }), /local_config_invalid/);
    assert.throws(
      () =>
        parseLocalInstallConfig({
          schoolId: "school-alpha",
          schoolName: "Alpha",
          licenseToken: "pas-une-licence",
        }),
      /local_config_invalid/
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("#639 migration explicite : export vérifié, altération et autre école refusées, import confirmé", () => {
  const directory = mkdtempSync(join(tmpdir(), "univia-migration-"));
  try {
    const dataDirectory = join(directory, "data");
    const backupDirectory = join(directory, "sauvegardes");
    const store = new LocalEventStore(dataDirectory, "school-alpha", "install-alpha");
    store.enqueue({
      eventId: "event-migration-1",
      schoolId: "school-alpha",
      type: "payment.recorded",
      payload: { amount: 1000 },
      createdAt: "2026-12-30T08:00:00.000Z",
    });
    const bundle = exportSourceMigration(store, backupDirectory, new Date("2026-12-30T12:00:00.000Z"));
    store.close();
    assert.equal(bundle.manifest.schoolId, "school-alpha");
    assert.equal(bundle.manifest.pendingSync, 1);
    assert.match(bundle.manifest.backupSha256, /^[a-f0-9]{64}$/);
    const verified = verifySourceMigration(bundle.manifestFile, "school-alpha");
    assert.equal(verified.manifest.installationId, "install-alpha");
    assert.throws(
      () => verifySourceMigration(bundle.manifestFile, "school-beta"),
      /migration_school_mismatch/
    );
    // Sans confirmation Direction : aucun import.
    assert.throws(
      () =>
        importSourceMigration({
          manifestFile: bundle.manifestFile,
          dataDirectory: join(directory, "cible"),
          expectedSchoolId: "school-alpha",
          confirmedByDirection: false,
        }),
      /migration_confirmation_required/
    );
    const imported = importSourceMigration({
      manifestFile: bundle.manifestFile,
      dataDirectory: join(directory, "cible"),
      expectedSchoolId: "school-alpha",
      confirmedByDirection: true,
    });
    assert.equal(imported.pending, 1);
    const reopened = new LocalEventStore(join(directory, "cible"), "school-alpha");
    assert.equal(reopened.pendingCount(), 1);
    reopened.close();
    // Altération du fichier de sauvegarde : empreinte refusée.
    writeFileSync(bundle.backupFile, "altéré");
    assert.throws(
      () => verifySourceMigration(bundle.manifestFile, "school-alpha"),
      /migration_backup_tampered/
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("#639 shell hors ligne : parité des étapes/libellés, Cloud jamais simulé", () => {
  const offline = readFileSync("desktop/ui/offline.html", "utf8");
  const setup = readFileSync("src/app/setup/SetupClient.tsx", "utf8");
  for (const label of [
    "Activation",
    "Mode",
    "Connexion",
    "Administrateur",
    "Vérification",
    "Scanner",
    "Prise en main",
    "Activez la licence de votre établissement",
    "Comment votre établissement va-t-il travailler ?",
    "Nous avons un serveur dans l’établissement",
    "Nous utilisons UNIVIA Cloud",
    "Cet ordinateur",
    "Serveur dédié existant",
    "Votre établissement est prêt.",
    "aucune bascule silencieuse",
  ]) {
    assert.ok(offline.includes(label), `hors ligne: ${label}`);
    assert.ok(setup.includes(label), `setup web: ${label}`);
  }
  assert.match(offline, /jamais simulé hors ligne/);
  assert.match(offline, /get_offline_bootstrap/);
  assert.match(offline, /provision_local_server/);
  assert.match(offline, /UNIVIA-REV1/);
  assert.doesNotMatch(offline, /service_role|NEXT_PUBLIC|PRIVATE_KEY/);
  const native = readFileSync("src-tauri/src/lib.rs", "utf8");
  assert.match(native, /offline\.html/);
  assert.match(native, /connect_timeout/);
  assert.match(native, /fn get_offline_bootstrap/);
  assert.match(native, /fn record_source_migration/);
  assert.match(native, /fn register_autonomous_startup/);
  assert.match(native, /migration_authorized/);
  const capability = JSON.parse(readFileSync("src-tauri/capabilities/offline.json", "utf8")) as {
    local: boolean;
    permissions: string[];
  };
  assert.equal(capability.local, true);
  assert.ok(capability.permissions.includes("local-provision:allow-get-offline-bootstrap"));
});

test("#639 service autonome Windows : tâche système au démarrage, retrait sans perte", () => {
  const install = readFileSync("scripts/install-univia-service.ps1", "utf8");
  assert.match(install, /New-ScheduledTaskTrigger -AtStartup/);
  assert.match(install, /UserId "SYSTEM"/);
  assert.match(install, /RestartCount 999/);
  assert.match(install, /UNIVIA_LOCAL_CONFIG_FILE/);
  assert.match(install, /administrateur local autorisé/);
  assert.doesNotMatch(install, /Invoke-Command|Enter-PSSession|New-PSSession/);
  const uninstall = readFileSync("scripts/uninstall-univia-service.ps1", "utf8");
  assert.match(uninstall, /Unregister-ScheduledTask/);
  assert.match(uninstall, /conservées/);
  const dedicated = readFileSync("scripts/setup-dedicated-server.ps1", "utf8");
  assert.match(dedicated, /démarrage autonome/);
  assert.match(dedicated, /install-univia-service\.ps1/);
  const build = readFileSync("scripts/build-windows.ps1", "utf8");
  assert.match(build, /install-univia-service\.ps1/);
  const server = readFileSync("desktop/local-server.ts", "utf8");
  assert.match(server, /UNIVIA_LOCAL_CONFIG_FILE/);
  assert.match(server, /source-migration\/export/);
  assert.match(setupMigrationPanel(), /MIGRATION EXPLICITE/);
});

function setupMigrationPanel(): string {
  return readFileSync("src/app/setup/SetupClient.tsx", "utf8");
}
