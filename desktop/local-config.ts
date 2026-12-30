import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Configuration fichier du serveur local autonome (#639).
 *
 * Le service Windows / serveur dédié démarre sans session utilisateur et
 * sans variables d'environnement posées à la main : il lit `install.json`
 * (même format que le provisioning Tauri et le paquet dédié) via
 * `UNIVIA_LOCAL_CONFIG_FILE`. Les variables d'environnement explicites
 * gardent priorité (tests, dépannage). Aucun secret n'est journalisé.
 */
export type LocalInstallConfig = {
  schoolId: string;
  schoolName: string;
  licenseToken: string;
  revocationListToken?: string;
  revocationListUrl?: string;
  setupToken?: string;
  installationId?: string;
  host?: string;
  pfxFile?: string;
  pfxPassphrase?: string;
  caFile?: string;
  cloudSyncUrl?: string;
  cloudSchoolToken?: string;
  dataDirectory?: string;
  port?: number;
};

function optionalString(value: unknown, max = 262144): string | undefined {
  return typeof value === "string" && value.length > 0 && value.length <= max
    ? value
    : undefined;
}

export function parseLocalInstallConfig(value: unknown): LocalInstallConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("local_config_invalid");
  }
  const record = value as Record<string, unknown>;
  const schoolId = optionalString(record.schoolId, 128);
  const schoolName = optionalString(record.schoolName, 200);
  const licenseToken = optionalString(record.licenseToken, 4096);
  if (
    !schoolId ||
    !/^[A-Za-z0-9._:-]{2,128}$/.test(schoolId) ||
    !schoolName ||
    schoolName.trim().length < 2 ||
    !licenseToken ||
    !licenseToken.startsWith("UNIVIA1.")
  ) {
    throw new Error("local_config_invalid");
  }
  const port =
    typeof record.port === "number" &&
    Number.isInteger(record.port) &&
    record.port >= 1 &&
    record.port <= 65535
      ? record.port
      : undefined;
  return {
    schoolId,
    schoolName,
    licenseToken,
    revocationListToken: optionalString(record.revocationListToken),
    revocationListUrl: optionalString(record.revocationListUrl, 2048),
    setupToken: optionalString(record.setupToken, 512),
    installationId: optionalString(record.installationId, 128),
    host: optionalString(record.host, 253),
    pfxFile: optionalString(record.pfxFile, 1024),
    pfxPassphrase: optionalString(record.pfxPassphrase, 512),
    caFile: optionalString(record.caFile, 1024),
    cloudSyncUrl: optionalString(record.cloudSyncUrl, 2048),
    cloudSchoolToken: optionalString(record.cloudSchoolToken, 512),
    dataDirectory: optionalString(record.dataDirectory, 1024),
    port,
  };
}

export function loadLocalInstallConfig(
  filePath: string
): { config: LocalInstallConfig; dataDirectory: string } {
  if (!existsSync(filePath)) throw new Error("local_config_missing");
  const config = parseLocalInstallConfig(
    JSON.parse(readFileSync(filePath, "utf8")) as unknown
  );
  return {
    config,
    dataDirectory: config.dataDirectory ?? join(dirname(filePath), "data"),
  };
}

/**
 * Projette la configuration fichier en variables attendues par le serveur,
 * sans écraser une variable déjà définie explicitement.
 */
export function applyLocalInstallConfig(
  filePath: string,
  env: Record<string, string | undefined> = process.env
): LocalInstallConfig {
  const { config, dataDirectory } = loadLocalInstallConfig(filePath);
  const values: Record<string, string | undefined> = {
    UNIVIA_LOCAL_DATA_DIR: dataDirectory,
    UNIVIA_SCHOOL_ID: config.schoolId,
    UNIVIA_SCHOOL_NAME: config.schoolName,
    UNIVIA_LICENSE_TOKEN: config.licenseToken,
    UNIVIA_REVOCATION_LIST_TOKEN: config.revocationListToken,
    UNIVIA_REVOCATION_LIST_URL: config.revocationListUrl,
    UNIVIA_SETUP_TOKEN: config.setupToken,
    UNIVIA_INSTALLATION_ID: config.installationId,
    UNIVIA_TLS_PFX_FILE: config.pfxFile,
    UNIVIA_TLS_PFX_PASSPHRASE: config.pfxPassphrase,
    UNIVIA_TLS_CA_FILE: config.caFile,
    UNIVIA_CLOUD_SYNC_URL: config.cloudSyncUrl,
    UNIVIA_CLOUD_SCHOOL_TOKEN: config.cloudSchoolToken,
    UNIVIA_LOCAL_PORT: config.port ? String(config.port) : undefined,
  };
  for (const [key, value] of Object.entries(values)) {
    if (value && !env[key]) env[key] = value;
  }
  return config;
}
