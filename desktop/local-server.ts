import { existsSync, readFileSync } from "node:fs";
import { createServer as createHttpServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { LocalEventStore } from "./local-store.ts";

export type LocalServerConfig = {
  dataDirectory: string;
  schoolId: string;
  schoolName: string;
  protocolVersion?: string;
  installationId?: string;
  tls?: { certificateFile: string; keyFile: string };
};

function json(response: ServerResponse, status: number, body: Record<string, unknown>) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}

function requestPath(request: IncomingMessage) {
  return new URL(request.url ?? "/", "http://univia.local").pathname;
}

/**
 * Petit point d'entrée de diagnostic du serveur local.
 *
 * Il ne prétend pas servir les routes métier web tant que l'adaptateur local
 * complet n'est pas branché. En production, la configuration TLS est
 * obligatoire pour permettre à l'assistant desktop de vérifier le serveur.
 */
export function createLocalHealthServer(config: LocalServerConfig): {
  server: Server;
  store: LocalEventStore;
} {
  const store = new LocalEventStore(config.dataDirectory, config.schoolId, config.installationId);
  const handler = (request: IncomingMessage, response: ServerResponse) => {
    if (request.method === "GET" && requestPath(request) === "/.well-known/univia/health") {
      json(response, 200, {
        status: "ok",
        installationId: store.installationId,
        schoolId: config.schoolId,
        schoolName: config.schoolName,
        protocolVersion: config.protocolVersion ?? "1.0",
        capabilities: ["local-first", "transactional-outbox"],
      });
      return;
    }
    json(response, 404, { error: "not_found" });
  };

  if (config.tls) {
    if (!existsSync(config.tls.certificateFile) || !existsSync(config.tls.keyFile)) {
      store.close();
      throw new Error("tls_files_unavailable");
    }
    return {
      server: createHttpsServer(
        {
          cert: readFileSync(config.tls.certificateFile),
          key: readFileSync(config.tls.keyFile),
        },
        handler
      ),
      store,
    };
  }
  return { server: createHttpServer(handler), store };
}

if (process.argv[1]?.endsWith("local-server.ts")) {
  const dataDirectory = process.env.UNIVIA_LOCAL_DATA_DIR;
  const schoolId = process.env.UNIVIA_SCHOOL_ID;
  const schoolName = process.env.UNIVIA_SCHOOL_NAME;
  if (!dataDirectory || !schoolId || !schoolName) {
    console.error("UNIVIA_LOCAL_DATA_DIR, UNIVIA_SCHOOL_ID et UNIVIA_SCHOOL_NAME sont requis.");
    process.exitCode = 2;
  } else {
    const tlsCertificate = process.env.UNIVIA_TLS_CERT_FILE;
    const tlsKey = process.env.UNIVIA_TLS_KEY_FILE;
    if (!tlsCertificate || !tlsKey) {
      console.error("UNIVIA_TLS_CERT_FILE et UNIVIA_TLS_KEY_FILE sont requis pour le service local.");
      process.exitCode = 2;
    } else {
      const { server, store } = createLocalHealthServer({
        dataDirectory,
        schoolId,
        schoolName,
        protocolVersion: process.env.UNIVIA_PROTOCOL_VERSION,
        tls: { certificateFile: tlsCertificate, keyFile: tlsKey },
      });
      const port = Number(process.env.UNIVIA_LOCAL_PORT ?? 47821);
      server.listen(port, "0.0.0.0", () => {
        console.log(`UNIVIA local server listening on https port ${port}`);
      });
      const shutdown = () => {
        server.close(() => {
          store.close();
          process.exit(0);
        });
      };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
    }
  }
}
