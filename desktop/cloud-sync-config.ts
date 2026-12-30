import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Coffre local du jeton de synchronisation par école (#644).
 *
 * Fichier `cloud-sync.json` (0600, écriture atomique) dans le dossier de
 * données du serveur local — jamais dans le navigateur, localStorage, les
 * journaux, le dépôt ou le binaire. Le statut exposé ne contient ni le
 * jeton ni son secret, seulement l'origine de l'endpoint et l'identifiant
 * public du jeton.
 */
export type CloudSyncConfig = {
  endpoint: string;
  schoolToken: string;
};

const TOKEN_PATTERN = /^univia_sync_([a-f0-9]{16})\.[A-Za-z0-9_-]{43}$/;

export function validateCloudSyncConfig(value: unknown): CloudSyncConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("cloud_sync_config_invalid");
  }
  const record = value as Record<string, unknown>;
  const endpoint = typeof record.endpoint === "string" ? record.endpoint.trim() : "";
  const schoolToken =
    typeof record.schoolToken === "string" ? record.schoolToken.trim() : "";
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error("cloud_sync_endpoint_invalid");
  }
  const loopback = ["127.0.0.1", "localhost", "::1"].includes(url.hostname);
  if (url.username || url.password || (url.protocol !== "https:" && !loopback)) {
    throw new Error("cloud_sync_endpoint_invalid");
  }
  if (!TOKEN_PATTERN.test(schoolToken)) {
    throw new Error("cloud_sync_token_invalid");
  }
  return { endpoint: url.toString(), schoolToken };
}

export class CloudSyncVault {
  readonly filePath: string;
  private current: CloudSyncConfig | null = null;

  constructor(dataDirectory: string) {
    mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    this.filePath = join(dataDirectory, "cloud-sync.json");
  }

  load(): CloudSyncConfig | null {
    if (!existsSync(this.filePath)) return null;
    try {
      this.current = validateCloudSyncConfig(
        JSON.parse(readFileSync(this.filePath, "utf8")) as unknown
      );
      return this.current;
    } catch {
      this.current = null;
      return null;
    }
  }

  save(config: CloudSyncConfig): CloudSyncConfig {
    const validated = validateCloudSyncConfig(config);
    const temporary = `${this.filePath}.tmp`;
    writeFileSync(temporary, JSON.stringify(validated, null, 2), { mode: 0o600 });
    renameSync(temporary, this.filePath);
    this.current = validated;
    return validated;
  }

  get config(): CloudSyncConfig | null {
    return this.current;
  }

  /** Statut sûr pour l'UI/journal : aucun secret, origine seulement. */
  status() {
    if (!this.current) return { configured: false as const };
    const url = new URL(this.current.endpoint);
    const tokenId = TOKEN_PATTERN.exec(this.current.schoolToken)?.[1] ?? null;
    return {
      configured: true as const,
      endpointOrigin: url.origin,
      tokenId,
    };
  }
}
