import { existsSync, readFileSync } from "node:fs";
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { join } from "node:path";
import { backupStore, listBackups } from "./backup.ts";
import { LocalJournal } from "./journal.ts";
import { LocalApp, type LicenseWriteState } from "./local-app.ts";
import { LocalAuth, isLocalRole, type LocalActor } from "./local-auth.ts";
import { LocalEventStore } from "./local-store.ts";
import { syncAllPending, type ProjectionSink } from "./sync-worker.ts";
import { calculateLicenseStatusAt, fetchRevocationList, REVOCATION_LIST_OFFICIAL_URL, UNIVIA_LICENSE_PUBLIC_KEY_B64URL, verifyLicenseToken, verifyRevocationListToken } from "../src/lib/desktop-onboarding.ts";
import { RevocationCache } from "./revocation-cache.ts";
import { CloudSyncVault, validateCloudSyncConfig } from "./cloud-sync-config.ts";
import { createCloudProjectionSink, verifyCloudSyncToken } from "./cloud-sink.ts";
import { applyLocalInstallConfig } from "./local-config.ts";
import { exportSourceMigration, verifySourceMigration } from "./source-migration.ts";

export type LocalServerConfig = {
  dataDirectory: string;
  schoolId: string;
  schoolName: string;
  protocolVersion?: string;
  installationId?: string;
  /** TLS obligatoire hors loopback explicite : PEM ou PFX Windows. */
  tls?:
    | { certificateFile: string; keyFile: string }
    | { pfxFile: string; passphrase?: string };
  tlsCaCertificateFile?: string;
  /** Dev/test seulement : HTTP sur 127.0.0.1, jamais sur le LAN. */
  allowInsecureLoopback?: boolean;
  /** Code d'installation affiché sur le poste serveur, requis pour l'identité détaillée depuis le LAN. */
  setupToken?: string;
  corsOrigins?: string[];
  licenseState?: LicenseWriteState | (() => LicenseWriteState);
  /** État de la liste de révocation (séquence/fraîcheur), sans identifiants. */
  revocationStatus?: () => Record<string, unknown>;
  cloudSink?: ProjectionSink;
  backupDirectory?: string;
  initialDirection?: { username: string; password: string };
  rateLimitPerMinute?: number;
};

export type LocalServer = {
  server: Server;
  store: LocalEventStore;
  auth: LocalAuth;
  app: LocalApp;
  journal: LocalJournal;
  config: LocalServerConfig;
  cloudSyncVault: CloudSyncVault;
};

const MAX_BODY_BYTES = 64 * 1024;

export function validatePort(value: unknown): number {
  const port = typeof value === "string" ? Number(value) : value;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("port_invalid");
  }
  return port;
}

function isLoopback(address: string | undefined): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function securityHeaders(response: ServerResponse) {
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("x-frame-options", "DENY");
  response.setHeader("referrer-policy", "no-referrer");
  response.setHeader("cache-control", "no-store");
}

function json(response: ServerResponse, status: number, body: Record<string, unknown>) {
  securityHeaders(response);
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new Error("body_too_large");
    chunks.push(buffer);
  }
  if (size === 0) return {};
  const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("body_invalid");
  }
  return parsed as Record<string, unknown>;
}

function bearerOrCookie(request: IncomingMessage): string | null {
  const authorization = request.headers.authorization;
  if (authorization?.startsWith("Bearer ")) return authorization.slice(7);
  const cookie = request.headers.cookie ?? "";
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === "univia_local_session") return decodeURIComponent(rest.join("="));
  }
  return null;
}

const ERROR_STATUS: Record<string, number> = {
  invalid_credentials: 401,
  account_locked: 423,
  forbidden: 403,
  school_mismatch: 403,
  license_read_only: 403,
  student_not_found: 404,
  application_not_pending: 409,
  application_not_approved: 409,
  work_not_found: 404,
  username_taken: 409,
  body_too_large: 413,
};

function errorStatus(error: unknown): number {
  const code = error instanceof Error ? error.message : "internal_error";
  if (ERROR_STATUS[code]) return ERROR_STATUS[code];
  if (/_invalid$|_required$|too_short/.test(code)) return 400;
  return 500;
}

/**
 * Serveur local de l'école : interface bundlée, auth par rôle, routes métier,
 * santé minimale publique (aucune identité d'école divulguée au LAN),
 * identité détaillée seulement loopback ou code d'installation, CORS
 * allowlist, rate-limit, TLS obligatoire hors loopback explicite.
 */
export function createLocalServer(config: LocalServerConfig): LocalServer {
  if (!config.tls && !config.allowInsecureLoopback) {
    throw new Error("tls_required");
  }
  const store = new LocalEventStore(config.dataDirectory, config.schoolId, config.installationId);
  const journal = new LocalJournal(config.dataDirectory);
  const cloudSyncVault = new CloudSyncVault(config.dataDirectory);
  cloudSyncVault.load();
  const auth = new LocalAuth(store);
  const licenseState = () =>
    typeof config.licenseState === "function"
      ? config.licenseState()
      : (config.licenseState ?? "active");
  const app = new LocalApp(store, licenseState);
  const initialDirection = config.initialDirection;
  // Do not keep the cleartext bootstrap password on the long-lived server
  // config object after LocalAuth has consumed it.
  config.initialDirection = undefined;
  if (initialDirection) {
    const created = auth.bootstrapDirection(
      initialDirection.username,
      initialDirection.password
    );
    if (created) journal.warn("initial_direction_created", { username: created.username });
  }
  const backupDirectory = config.backupDirectory ?? join(config.dataDirectory, "sauvegardes");
  const protocolVersion = config.protocolVersion ?? "1.0";
  const corsOrigins = new Set(config.corsOrigins ?? []);
  const rateLimit = config.rateLimitPerMinute ?? 300;
  const hits = new Map<string, { windowStart: number; count: number }>();

  function rateLimited(request: IncomingMessage): boolean {
    const key = request.socket.remoteAddress ?? "unknown";
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || now - entry.windowStart >= 60_000) {
      hits.set(key, { windowStart: now, count: 1 });
      return false;
    }
    entry.count += 1;
    return entry.count > rateLimit;
  }

  function detailedHealthAllowed(request: IncomingMessage): boolean {
    if (isLoopback(request.socket.remoteAddress)) return true;
    const token = request.headers["x-univia-setup-token"];
    return Boolean(config.setupToken && typeof token === "string" && token === config.setupToken);
  }

  function requireActor(request: IncomingMessage, response: ServerResponse): LocalActor | null {
    const actor = auth.actorForToken(bearerOrCookie(request));
    if (!actor) {
      json(response, 401, { error: "unauthenticated" });
      return null;
    }
    return actor;
  }

  const handler = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? "/", "http://univia.local");
    const path = url.pathname;
    const origin = request.headers.origin;
    if (origin && corsOrigins.has(origin)) {
      response.setHeader("access-control-allow-origin", origin);
      response.setHeader("access-control-allow-credentials", "true");
      response.setHeader("access-control-allow-headers", "content-type, authorization, x-univia-setup-token");
      response.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
      response.setHeader("vary", "Origin");
    }
    if (request.method === "OPTIONS") {
      securityHeaders(response);
      response.writeHead(origin && corsOrigins.has(origin) ? 204 : 403);
      response.end();
      return;
    }
    if (rateLimited(request)) {
      json(response, 429, { error: "rate_limited" });
      return;
    }

    try {
      if (request.method === "GET" && (path === "/" || path === "/index.html")) {
        const uiFile = process.env.UNIVIA_LOCAL_UI_FILE ?? join(process.cwd(), "desktop", "ui", "index.html");
        securityHeaders(response);
        response.setHeader(
          "content-security-policy",
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'"
        );
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end(existsSync(uiFile) ? readFileSync(uiFile) : "<h1>UNIVIA local</h1>");
        return;
      }

      if (request.method === "GET" && path === "/.well-known/univia/ca.cer") {
        if (!config.tlsCaCertificateFile || !existsSync(config.tlsCaCertificateFile)) {
          json(response, 404, { error: "certificate_not_available" });
          return;
        }
        securityHeaders(response);
        response.writeHead(200, {
          "content-type": "application/pkix-cert",
          "content-disposition": 'attachment; filename="univia-local-root.cer"',
          "content-length": String(readFileSync(config.tlsCaCertificateFile).byteLength),
        });
        response.end(readFileSync(config.tlsCaCertificateFile));
        return;
      }

      if (request.method === "GET" && path === "/.well-known/univia/health") {
        const stats = store.stats();
        const base = {
          status: stats.integrity === "ok" ? "ok" : "degraded",
          protocolVersion,
          capabilities: ["local-first", "transactional-outbox", "local-roles"],
        };
        if (!detailedHealthAllowed(request)) {
          json(response, 200, base);
          return;
        }
        json(response, 200, {
          ...base,
          installationId: store.installationId,
          schoolId: config.schoolId,
          schoolName: config.schoolName,
          database: stats.integrity,
          pendingSync: stats.pending,
          deadLetter: stats.deadLetter,
          lastSyncAt: stats.lastSyncAt,
          lastBackupAt: stats.lastBackupAt,
          licenseState: licenseState(),
          revocation: config.revocationStatus ? config.revocationStatus() : null,
        });
        return;
      }

      if (request.method === "POST" && path === "/api/auth/login") {
        const body = await readJsonBody(request);
        const result = auth.login(String(body.username ?? ""), String(body.password ?? ""));
        journal.info("login", { username: result.actor.username, role: result.actor.role });
        securityHeaders(response);
        response.setHeader(
          "set-cookie",
          `univia_local_session=${encodeURIComponent(result.token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${12 * 60 * 60}${config.tls ? "; Secure" : ""}`
        );
        response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
        response.end(
          JSON.stringify({
            token: result.token,
            expiresAt: result.expiresAt,
            user: { id: result.actor.userId, username: result.actor.username },
            role: result.actor.role,
            schoolId: config.schoolId,
          })
        );
        return;
      }

      if (request.method === "POST" && path === "/api/auth/logout") {
        auth.logout(bearerOrCookie(request));
        json(response, 200, { ok: true });
        return;
      }

      if (request.method === "GET" && path === "/api/auth/context") {
        const actor = requireActor(request, response);
        if (!actor) return;
        json(response, 200, {
          user: { id: actor.userId, username: actor.username },
          // L'onboarding attend director/admin ; les autres rôles gardent leur nom.
          role: actor.role === "direction" ? "director" : actor.role,
          localRole: actor.role,
          schoolId: config.schoolId,
          school: { id: config.schoolId, name: config.schoolName },
        });
        return;
      }

      // POST /api/setup/scanner/pair — vérification du compte de pointage (director seulement)
      if (request.method === "POST" && path === "/api/setup/scanner/pair") {
        const setupTokenHeader = request.headers["x-univia-setup-token"];
        const isSetupRequest = config.setupToken && typeof setupTokenHeader === "string" && setupTokenHeader === config.setupToken;
        let payload: Record<string, unknown>;
        try {
          payload = await readJsonBody(request);
        } catch {
          json(response, 400, { error: "corps_invalide" });
          return;
        }
        const expectedSchoolId = String(payload.expectedSchoolId ?? "");
        const expectedUserId = String(payload.expectedUserId ?? "");
        if (!expectedSchoolId || !expectedUserId) {
          json(response, 400, { error: "champs_requis" });
          return;
        }
        if (expectedSchoolId !== config.schoolId) {
          json(response, 403, { error: "etablissement_incorrect" });
          return;
        }
        // Si c'est une requête de setup avec le token, on autorise sans session utilisateur
        // Sinon, on exige une session director valide
        let actor: { userId: string; role: string } | null = null;
        if (isSetupRequest) {
          // Le setup demande de vérifier que l'utilisateur existe et est director
          // On ne peut pas vérifier le mot de passe ici, on fait confiance au setup
          // pour avoir validé l'utilisateur avant d'appeler cet endpoint
          actor = { userId: expectedUserId, role: "director" };
        } else {
          const authActor = requireActor(request, response);
          if (!authActor) return;
          if (authActor.role !== "direction") {
            json(response, 403, { error: "role_non_autorise" });
            return;
          }
          if (authActor.userId !== expectedUserId) {
            json(response, 403, { error: "etablissement_incorrect" });
            return;
          }
          actor = { userId: authActor.userId, role: "director" };
        }
        json(response, 200, {
          userId: actor.userId,
          role: actor.role,
          schoolId: config.schoolId,
        });
        return;
      }

      const actor = requireActor(request, response);
      if (!actor) return;
      const body = request.method === "POST" ? await readJsonBody(request) : {};

      if (request.method === "GET" && path === "/api/local/students") {
        json(response, 200, { students: app.listStudents(actor) });
      } else if (request.method === "POST" && path === "/api/local/students") {
        json(response, 201, app.createStudent(actor, body as never));
      } else if (request.method === "POST" && path === "/api/local/applications") {
        json(response, 201, app.submitApplication(actor, body as never));
      } else if (request.method === "POST" && path === "/api/local/applications/decide") {
        json(response, 200, app.decideApplication(actor, body as never));
      } else if (request.method === "POST" && path === "/api/local/applications/validate") {
        json(response, 200, app.validateApplication(actor, body as never));
      } else if (request.method === "POST" && path === "/api/local/payments") {
        json(response, 201, app.recordPayment(actor, body as never));
      } else if (request.method === "POST" && path === "/api/local/attendance") {
        json(response, 200, app.markAttendance(actor, body as never));
      } else if (request.method === "POST" && path === "/api/local/grades") {
        json(response, 201, app.enterGrade(actor, body as never));
      } else if (request.method === "POST" && path === "/api/local/grades/publish") {
        json(response, 200, app.publishGrades(actor));
      } else if (request.method === "GET" && path === "/api/local/work") {
        const role = url.searchParams.get("role");
        json(response, 200, {
          work: app.workQueue(actor, isLocalRole(role) ? role : undefined),
        });
      } else if (request.method === "POST" && path === "/api/local/work/complete") {
        json(response, 200, app.completeWork(actor, String(body.workId ?? "")));
      } else if (request.method === "GET" && path === "/api/local/status") {
        if (actor.role !== "direction" && actor.role !== "scolarite") {
          throw new Error("forbidden");
        }
        json(response, 200, {
          schoolId: config.schoolId,
          schoolName: config.schoolName,
          licenseState: licenseState(),
          ...store.stats(),
          backups: listBackups(backupDirectory).slice(0, 5),
          cloudConfigured: Boolean(config.cloudSink),
          cloudSync: cloudSyncVault.config
            ? cloudSyncVault.status()
            : { configured: Boolean(config.cloudSink) },
          revocation: config.revocationStatus ? config.revocationStatus() : null,
        });
      } else if (request.method === "POST" && path === "/api/local/cloud-sync/configure") {
        // Direction uniquement : le jeton va dans le coffre local 0600,
        // jamais renvoyé ni journalisé. Aucun envoi métier à la configuration.
        if (actor.role !== "direction") throw new Error("forbidden");
        const validated = validateCloudSyncConfig({
          endpoint:
            typeof body.endpoint === "string" && body.endpoint.trim()
              ? body.endpoint
              : "https://univiaschool.vercel.app/api/cloud-sync/ingest",
          schoolToken: body.schoolToken,
        });
        cloudSyncVault.save(validated);
        config.cloudSink = createCloudProjectionSink({
          endpoint: validated.endpoint,
          schoolToken: validated.schoolToken,
          projection: () => app.publicProjection(),
          allowInsecureLoopback: Boolean(config.allowInsecureLoopback),
        });
        journal.info("cloud_sync_configured", { ...cloudSyncVault.status() });
        json(response, 200, { cloudSync: cloudSyncVault.status() });
      } else if (request.method === "POST" && path === "/api/local/cloud-sync/test") {
        if (actor.role !== "direction") throw new Error("forbidden");
        const current = cloudSyncVault.config;
        if (!current) {
          json(response, 503, { error: "cloud_not_configured" });
          return;
        }
        const verified = await verifyCloudSyncToken({
          endpoint: current.endpoint,
          schoolToken: current.schoolToken,
          schoolId: config.schoolId,
          allowInsecureLoopback: Boolean(config.allowInsecureLoopback),
        });
        json(response, verified ? 200 : 502, { verified });
      } else if (request.method === "POST" && path === "/api/local/sync") {
        if (actor.role !== "direction") throw new Error("forbidden");
        if (!config.cloudSink) {
          json(response, 503, { error: "cloud_not_configured", pending: store.pendingCount() });
          return;
        }
        const result = await syncAllPending(store, config.cloudSink);
        journal.info("sync_manual", { ...result });
        json(response, result.ok ? 200 : 502, { ...result });
      } else if (request.method === "POST" && path === "/api/local/source-migration/export") {
        // Migration explicite entre sources de vérité (#639) : paquet
        // vérifié (sauvegarde + manifeste SHA-256), Direction uniquement.
        if (actor.role !== "direction") throw new Error("forbidden");
        const bundle = exportSourceMigration(store, backupDirectory);
        journal.info("source_migration_exported", {
          schoolId: bundle.manifest.schoolId,
          pendingSync: bundle.manifest.pendingSync,
        });
        json(response, 200, { manifest: bundle.manifest });
      } else if (request.method === "POST" && path === "/api/local/source-migration/verify") {
        if (actor.role !== "direction") throw new Error("forbidden");
        const name = typeof body.manifestFile === "string" ? body.manifestFile : "";
        if (!/^univia-migration-[A-Za-z0-9-]+\.json$/.test(name)) {
          throw new Error("migration_manifest_invalid");
        }
        const verified = verifySourceMigration(join(backupDirectory, name), config.schoolId);
        json(response, 200, { verified: true, manifest: verified.manifest });
      } else if (request.method === "POST" && path === "/api/local/backup") {
        if (actor.role !== "direction") throw new Error("forbidden");
        const result = backupStore(store, backupDirectory);
        journal.info("backup_manual", { file: result.file, pending: result.pending });
        json(response, 200, { ...result });
      } else if (request.method === "POST" && path === "/api/local/users") {
        if (actor.role !== "direction") throw new Error("forbidden");
        const created = auth.createUser(body as never);
        journal.info("user_created", { username: created.username, role: created.role });
        json(response, 201, { user: created });
      } else {
        json(response, 404, { error: "not_found" });
      }
    } catch (error) {
      const code = error instanceof Error ? error.message : "internal_error";
      if (errorStatus(error) >= 500) journal.error("request_failed", { path, code });
      json(response, errorStatus(error), { error: code });
    }
  };

  let server: Server;
  if (config.tls) {
    if ("pfxFile" in config.tls) {
      if (!existsSync(config.tls.pfxFile)) {
        store.close();
        throw new Error("tls_files_unavailable");
      }
      server = createHttpsServer(
        {
          pfx: readFileSync(config.tls.pfxFile),
          ...(config.tls.passphrase ? { passphrase: config.tls.passphrase } : {}),
        },
        handler
      );
      // TLS has loaded the PFX into its secure context; do not keep the
      // passphrase in the long-lived application config object.
      config.tls.passphrase = "";
    } else {
      if (!existsSync(config.tls.certificateFile) || !existsSync(config.tls.keyFile)) {
        store.close();
        throw new Error("tls_files_unavailable");
      }
      server = createHttpsServer(
        {
          cert: readFileSync(config.tls.certificateFile),
          key: readFileSync(config.tls.keyFile),
        },
        handler
      );
    }
  } else {
    server = createHttpServer(handler);
  }
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  return { server, store, auth, app, journal, config, cloudSyncVault };
}

/** Compatibilité ancien nom (diagnostic) — même serveur complet. */
export const createLocalHealthServer = createLocalServer;

export async function listenLocalServer(
  local: LocalServer,
  port: number,
  host?: string
): Promise<{ port: number; host: string }> {
  const validPort = port === 0 ? 0 : validatePort(port); // 0 = port éphémère (tests)
  const bindHost = host ?? (local.config.tls ? "0.0.0.0" : "127.0.0.1");
  if (!local.config.tls && !isLoopback(bindHost)) {
    return Promise.reject(new Error("tls_required_for_lan"));
  }
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    local.server.once("error", onError);
    local.server.listen(validPort, bindHost, () => {
      local.server.off("error", onError);
      const address = local.server.address();
      resolve({
        port: typeof address === "object" && address ? address.port : validPort,
        host: bindHost,
      });
    });
  });
}

/** Arrêt borné : les connexions keep-alive ne pendent plus le service. */
export function closeLocalServer(local: LocalServer, timeoutMs = 5_000): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      local.server.closeAllConnections?.();
    }, timeoutMs);
    timer.unref?.();
    local.server.close(() => {
      clearTimeout(timer);
      try {
        local.store.close();
      } catch {
        /* déjà fermé */
      }
      resolve();
    });
    local.server.closeIdleConnections?.();
  });
}

if (process.env.UNIVIA_VERIFY_LICENSE_ONLY === "1") {
  void (async () => {
    const schoolId = process.env.UNIVIA_SCHOOL_ID;
    const licenseToken = process.env.UNIVIA_LICENSE_TOKEN;
    const revocationToken = process.env.UNIVIA_REVOCATION_LIST_TOKEN;
    if (!schoolId || !licenseToken) {
      process.exitCode = 2;
      return;
    }
    // #646 : pas de vérification sans liste de révocation fraîche — jeton
    // fourni par le setup, sinon récupération depuis la source officielle.
    let revokedLicenseIds: string[] | undefined;
    if (revocationToken) {
      const revocation = await verifyRevocationListToken(
        revocationToken,
        UNIVIA_LICENSE_PUBLIC_KEY_B64URL
      );
      if (!revocation.ok) {
        process.exitCode = 2;
        return;
      }
      revokedLicenseIds = revocation.revokedLicenseIds;
    } else {
      const fetched = await fetchRevocationList({
        endpoint: process.env.UNIVIA_REVOCATION_LIST_URL || REVOCATION_LIST_OFFICIAL_URL,
        timeoutMs: 5000,
      });
      if (!fetched.ok) {
        process.exitCode = 2;
        return;
      }
      revokedLicenseIds = fetched.list.revokedLicenseIds;
    }
    const verified = await verifyLicenseToken(
      licenseToken,
      UNIVIA_LICENSE_PUBLIC_KEY_B64URL,
      { expectedSchoolId: schoolId, revokedLicenseIds }
    );
    if (!verified.ok || verified.license.status === "revoked") {
      process.exitCode = 2;
      return;
    }
    process.exitCode = 0;
  })().catch(() => {
    process.exitCode = 2;
  });
} else if (
  process.env.UNIVIA_SIDECAR === "1" ||
  process.argv[1]?.includes("local-server")
) {
  void (async () => {
    // #639 service autonome : configuration fichier install.json, sans
    // session utilisateur ni variables posées à la main.
    if (process.env.UNIVIA_LOCAL_CONFIG_FILE) {
      applyLocalInstallConfig(process.env.UNIVIA_LOCAL_CONFIG_FILE);
    }
    const { maybeDailyBackup } = await import("./backup.ts");
    const { DailyScheduler } = await import("./scheduler.ts");
    const dataDirectory = process.env.UNIVIA_LOCAL_DATA_DIR;
    const schoolId = process.env.UNIVIA_SCHOOL_ID;
    const schoolName = process.env.UNIVIA_SCHOOL_NAME;
    const installationId = process.env.UNIVIA_INSTALLATION_ID;
    if (!dataDirectory || !schoolId || !schoolName) {
      console.error("UNIVIA_LOCAL_DATA_DIR, UNIVIA_SCHOOL_ID et UNIVIA_SCHOOL_NAME sont requis.");
      process.exitCode = 2;
      return;
    }
    const tlsCertificate = process.env.UNIVIA_TLS_CERT_FILE;
    const tlsKey = process.env.UNIVIA_TLS_KEY_FILE;
    const pfxFile = process.env.UNIVIA_TLS_PFX_FILE;
    const insecureLoopback = process.env.UNIVIA_ALLOW_INSECURE_LOOPBACK === "1";
    if (!pfxFile && (!tlsCertificate || !tlsKey) && !insecureLoopback) {
      console.error(
        "TLS requis : UNIVIA_TLS_CERT_FILE et UNIVIA_TLS_KEY_FILE (ou UNIVIA_ALLOW_INSECURE_LOOPBACK=1 pour un test sur ce poste seul)."
      );
      process.exitCode = 2;
      return;
    }
    const licenseToken = process.env.UNIVIA_LICENSE_TOKEN;
    const licensePublicKey = UNIVIA_LICENSE_PUBLIC_KEY_B64URL;
    if (!licenseToken || !licensePublicKey) {
      console.error("license_required");
      process.exitCode = 2;
      return;
    }
    // #646 : liste de révocation signée — cache local vérifié (plancher
    // anti-rollback), graine du provisioning, puis rafraîchissement depuis
    // la source officielle au démarrage et périodiquement. Sans liste
    // fraîche vérifiable : lecture seule, données préservées, jamais de
    // liste vide silencieuse.
    const revocationCache = new RevocationCache(dataDirectory);
    await revocationCache.load();
    const revocationSeed = process.env.UNIVIA_REVOCATION_LIST_TOKEN;
    if (revocationSeed && !(await revocationCache.seed(revocationSeed))) {
      console.error("revocation_list_invalid");
      process.exitCode = 2;
      return;
    }
    const revocationUrl =
      process.env.UNIVIA_REVOCATION_LIST_URL || REVOCATION_LIST_OFFICIAL_URL;
    await revocationCache.refresh(revocationUrl, { timeoutMs: 5000 });
    const verifiedLicense = await verifyLicenseToken(licenseToken, licensePublicKey, {
      expectedSchoolId: schoolId,
      revokedLicenseIds: revocationCache.revokedLicenseIds(),
    });
    if (!verifiedLicense.ok || verifiedLicense.license.status === "revoked") {
      console.error("license_invalid");
      process.exitCode = 2;
      return;
    }
    const verifiedSchoolId = verifiedLicense.license.claims.schoolId;
    const verifiedSchoolName = verifiedLicense.license.claims.schoolName;
    const licenseState = (): LicenseWriteState => {
      const status =
        calculateLicenseStatusAt(verifiedLicense.license.claims, {
          now: new Date(),
          revokedLicenseIds: revocationCache.revokedLicenseIds(),
        }) ?? "revoked";
      if (status === "revoked" || status === "read_only") return status;
      // Liste absente ou expirée sans rafraîchissement : écritures
      // suspendues (lecture seule) jusqu'au retour d'une liste fraîche.
      return revocationCache.freshness() === "fresh" ? status : "read_only";
    };
    let cloudSink: ProjectionSink | undefined;
    const local = createLocalServer({
      dataDirectory,
      schoolId: verifiedSchoolId,
      schoolName: verifiedSchoolName,
      installationId: installationId || undefined,
      protocolVersion: process.env.UNIVIA_PROTOCOL_VERSION,
      tls:
        pfxFile
          ? { pfxFile, ...(process.env.UNIVIA_TLS_PFX_PASSPHRASE ? { passphrase: process.env.UNIVIA_TLS_PFX_PASSPHRASE } : {}) }
          : tlsCertificate && tlsKey
            ? { certificateFile: tlsCertificate, keyFile: tlsKey }
            : undefined,
      tlsCaCertificateFile: process.env.UNIVIA_TLS_CA_FILE,
      allowInsecureLoopback: insecureLoopback,
      setupToken: process.env.UNIVIA_SETUP_TOKEN,
      corsOrigins: (process.env.UNIVIA_CORS_ORIGINS ?? "")
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
      licenseState,
      revocationStatus: () => revocationCache.status(),
      initialDirection:
        process.env.UNIVIA_ADMIN_USERNAME && process.env.UNIVIA_ADMIN_PASSWORD
          ? {
              username: process.env.UNIVIA_ADMIN_USERNAME,
              password: process.env.UNIVIA_ADMIN_PASSWORD,
            }
          : undefined,
    });

    // Bootstrap and cryptographic material are no longer needed as environment
    // variables after the DB, auth, TLS context and licence state are created.
    for (const key of [
      "UNIVIA_ADMIN_USERNAME",
      "UNIVIA_ADMIN_PASSWORD",
      "UNIVIA_LICENSE_TOKEN",
      "UNIVIA_REVOCATION_LIST_TOKEN",
      "UNIVIA_TLS_PFX_PASSPHRASE",
      "UNIVIA_SETUP_TOKEN",
    ]) {
      delete process.env[key];
    }

    // #644 : jeton par école depuis l'environnement du service ou le coffre
    // local ; URL officielle par défaut. Aucune clé Supabase embarquée.
    const envSyncToken = process.env.UNIVIA_CLOUD_SCHOOL_TOKEN;
    const vaultSync = local.cloudSyncVault.config;
    if (envSyncToken) {
      cloudSink = createCloudProjectionSink({
        endpoint:
          process.env.UNIVIA_CLOUD_SYNC_URL ||
          "https://univiaschool.vercel.app/api/cloud-sync/ingest",
        schoolToken: envSyncToken,
        projection: () => local.app.publicProjection(),
      });
      local.config.cloudSink = cloudSink;
    } else if (vaultSync) {
      cloudSink = createCloudProjectionSink({
        endpoint: vaultSync.endpoint,
        schoolToken: vaultSync.schoolToken,
        projection: () => local.app.publicProjection(),
      });
      local.config.cloudSink = cloudSink;
    }
    // The sink captures the credential; remove it from the long-lived process environment.
    delete process.env.UNIVIA_CLOUD_SCHOOL_TOKEN;
    const port = validatePort(process.env.UNIVIA_LOCAL_PORT ?? 47821);
    const backupDirectory = join(dataDirectory, "sauvegardes");
    const scheduler = new DailyScheduler(
      async () => {
        const backup = maybeDailyBackup(local.store, backupDirectory);
        local.journal.info("daily_backup", { skipped: backup.skipped });
        if (cloudSink) {
          const result = await syncAllPending(local.store, cloudSink);
          local.journal.info("daily_sync", { ...result });
        } else {
          local.journal.warn("daily_sync_skipped", { reason: "cloud_not_configured" });
        }
      },
      {
        hour: Number(process.env.UNIVIA_SYNC_HOUR ?? 18),
        onError: (error) =>
          local.journal.error("daily_job_failed", {
            code: error instanceof Error ? error.message : "unknown",
          }),
      }
    );
    scheduler.start();
    const recheckHours = Math.min(
      24,
      Math.max(1, Number(process.env.UNIVIA_REVOCATION_RECHECK_HOURS ?? 6) || 6)
    );
    const revocationTimer = setInterval(() => {
      void revocationCache.refresh(revocationUrl, { timeoutMs: 5000 }).then((result) => {
        local.journal.info("revocation_recheck", { ...result });
      });
    }, recheckHours * 60 * 60 * 1000);
    revocationTimer.unref?.();
    local.journal.info("revocation_status", { ...revocationCache.status() });
    const { host } = await listenLocalServer(local, port);
    local.journal.info("server_started", { host, port, tls: Boolean(pfxFile || tlsCertificate) });
    console.log(`UNIVIA local server listening on ${host}:${port} (${pfxFile || tlsCertificate ? "https" : "http loopback"})`);
    const shutdown = () => {
      scheduler.stop();
      clearInterval(revocationTimer);
      void closeLocalServer(local).then(() => process.exit(0));
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  })().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "local_server_failed");
    process.exitCode = 1;
  });
}
