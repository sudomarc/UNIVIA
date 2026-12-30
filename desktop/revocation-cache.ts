import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  fetchRevocationList,
  revocationListFreshness,
  UNIVIA_LICENSE_PUBLIC_KEYS_B64URL,
  verifyRevocationListToken,
  type VerifiedRevocationList,
} from "../src/lib/desktop-onboarding.ts";

/**
 * Cache local de la liste signée de révocation (#646), dans le dossier de
 * données du serveur local. Le jeton stocké est public et signé ; il est
 * revérifié cryptographiquement à chaque lecture et sert de plancher
 * anti-rollback même après expiration. Écriture atomique, mode 0600.
 */
export class RevocationCache {
  readonly filePath: string;
  private current: VerifiedRevocationList | null = null;
  lastCheckedAt: string | null = null;
  lastSource: "network" | "cache" | "seed" | null = null;

  private readonly publicKeys: string | string[];

  constructor(
    dataDirectory: string,
    publicKeys: string | string[] = UNIVIA_LICENSE_PUBLIC_KEYS_B64URL
  ) {
    mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    this.filePath = join(dataDirectory, "revocation-list.json");
    this.publicKeys = publicKeys;
  }

  get list(): VerifiedRevocationList | null {
    return this.current;
  }

  freshness(now = new Date()): "missing" | "fresh" | "expired" {
    return revocationListFreshness(this.current, now);
  }

  revokedLicenseIds(): string[] {
    return this.current?.revokedLicenseIds ?? [];
  }

  status(now = new Date()) {
    return {
      freshness: this.freshness(now),
      sequence: this.current?.sequence ?? null,
      issuedAt: this.current?.issuedAt ?? null,
      expiresAt: this.current?.expiresAt ?? null,
      lastCheckedAt: this.lastCheckedAt,
      lastSource: this.lastSource,
    };
  }

  /** Charge et revérifie la copie disque (expirée acceptée comme plancher). */
  async load(): Promise<VerifiedRevocationList | null> {
    if (!existsSync(this.filePath)) return null;
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as {
        token?: unknown;
      };
      if (typeof parsed?.token !== "string") return null;
      const payload = parsed.token.split(".")[1];
      let claimedIssuedAt = Date.now();
      if (payload) {
        const decoded = Buffer.from(
          payload.replace(/-/g, "+").replace(/_/g, "/"),
          "base64"
        ).toString("utf8");
        const claims = JSON.parse(decoded) as { issuedAt?: unknown };
        if (typeof claims.issuedAt === "string") {
          claimedIssuedAt = Math.min(Date.parse(claims.issuedAt) || Date.now(), Date.now());
        }
      }
      const verified = await verifyRevocationListToken(
        parsed.token,
        this.publicKeys,
        { now: new Date(claimedIssuedAt) }
      );
      if (!verified.ok) return null;
      this.current = verified.list;
      return this.current;
    } catch {
      return null;
    }
  }

  private persist(list: VerifiedRevocationList) {
    const temporary = `${this.filePath}.tmp`;
    writeFileSync(
      temporary,
      JSON.stringify({ token: list.token, sequence: list.sequence }, null, 2),
      { mode: 0o600 }
    );
    renameSync(temporary, this.filePath);
    this.current = list;
  }

  /**
   * Accepte un jeton fourni par le provisioning (setup) s'il est valide,
   * frais et sans rollback par rapport au cache. Retourne false sinon,
   * sans jamais écraser une copie plus récente.
   */
  async seed(token: string | undefined, now = new Date()): Promise<boolean> {
    if (!token) return false;
    const verified = await verifyRevocationListToken(token, this.publicKeys, {
      now,
      cached: this.current,
    });
    if (!verified.ok) return false;
    this.persist(verified.list);
    this.lastCheckedAt = now.toISOString();
    this.lastSource = "seed";
    return true;
  }

  /**
   * Rafraîchit depuis la source officielle. Hors ligne ou réponse
   * invalide/rollback : conserve la copie vérifiée ; la fraîcheur
   * résultante décide lecture seule ou non côté serveur.
   */
  async refresh(
    endpoint: string,
    options: { fetcher?: typeof fetch; now?: Date; timeoutMs?: number; allowInsecureLoopback?: boolean } = {}
  ): Promise<{ ok: boolean; freshness: "missing" | "fresh" | "expired"; source: string | null }> {
    const now = options.now ?? new Date();
    const result = await fetchRevocationList({
      endpoint,
      fetcher: options.fetcher,
      publicKey: this.publicKeys,
      cached: this.current,
      now,
      timeoutMs: options.timeoutMs,
      allowInsecureLoopback: options.allowInsecureLoopback,
    });
    this.lastCheckedAt = now.toISOString();
    if (result.ok) {
      if (result.source === "network") this.persist(result.list);
      else this.current = result.list;
      this.lastSource = result.source;
      return { ok: true, freshness: this.freshness(now), source: result.source };
    }
    return { ok: false, freshness: this.freshness(now), source: null };
  }
}
