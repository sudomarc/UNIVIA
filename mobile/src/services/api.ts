/**
 * Client API de l'app mobile — réutilise les endpoints du backend Next.js
 * existants (aucune logique métier dupliquée) :
 *   GET  /api/scan/context   — classes + cours du jour (Conakry)
 *   GET  /api/dashboard      — compteur réel du cours
 *   POST /api/scan           — pointage (validation serveur)
 * Session : `Authorization: Bearer <jwt>` Supabase (les cookies web ne
 * s'appliquent pas à React Native).
 */

import { accessToken, session } from "./auth";
import { mapReplayScanResponse, mapScanResponse, type ScanEtat } from "../lib/scanStatus";
import type { FileItem, ReplayResult } from "../lib/queue";
import {
  parseScannerIdentity,
  resolveScannerIdentityForQueue,
  type ScannerIdentity,
} from "../lib/scannerIdentity";
import { getConfig } from "../lib/configStore";
import { schoolScopedApiPath } from "../lib/tenantRouting";
import { loadScannerIdentity, saveScannerIdentity } from "./scannerIdentityStorage";

let contextToken: string | null = null;
let contextResolved = false;
let contextSchoolSlug: string | null = null;
let contextUserId: string | null = null;

async function schoolScopedPath(path: string, token: string | null): Promise<string | null> {
  const routes = [
    "/api/scan/context",
    "/api/scan",
    "/api/dashboard",
  ];
  const pathname = path.split(/[?#]/, 1)[0];
  if (!routes.includes(pathname)) return path;
  if (!token) return null;

  if (!contextResolved || contextToken !== token) {
    contextToken = token;
    contextResolved = false;
    contextSchoolSlug = null;
    contextUserId = null;
    try {
      const base = getConfig().apiBaseUrl.replace(/\/+$/, "");
      let response: Response;
      try {
        response = await fetch(base + "/api/auth/context", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
      } catch {
        throw new Error("school_context_unavailable");
      }

      if (response.status === 401 || response.status === 403) {
        throw new Error("school_context_denied");
      }
      if (!response.ok) throw new Error("school_context_unavailable");

      let account: unknown;
      try {
        account = await response.json();
      } catch {
        throw new Error("school_context_denied");
      }
      const context = account && typeof account === "object"
        ? account as { user?: { id?: unknown }; school?: { slug?: unknown } | null }
        : null;
      const identity = parseScannerIdentity({
        userId: context?.user?.id,
        schoolSlug: context?.school?.slug,
      });
      if (!identity) throw new Error("school_context_denied");

      contextSchoolSlug = identity.schoolSlug;
      contextUserId = identity.userId;
      contextResolved = true;
      await saveScannerIdentity(identity).catch(() => undefined);
    } catch (error) {
      if (error instanceof Error && error.message === "school_context_denied") throw error;
      if (!contextResolved) throw new Error("school_context_unavailable");
    }
  }

  return schoolScopedApiPath(path, contextSchoolSlug);
}

export async function identiteScannerCourante(): Promise<ScannerIdentity | null> {
  const currentSession = await session();
  const token = currentSession?.access_token ?? null;
  const userId = currentSession?.user.id;
  if (!token || typeof userId !== "string") return null;

  return resolveScannerIdentityForQueue(
    userId,
    async () => {
      const path = await schoolScopedPath("/api/scan/context", token);
      if (
        !path ||
        !contextResolved ||
        !contextUserId ||
        !contextSchoolSlug ||
        contextUserId.toLowerCase() !== userId.toLowerCase()
      ) return null;
      const identity = { userId: contextUserId, schoolSlug: contextSchoolSlug };
      await saveScannerIdentity(identity).catch(() => undefined);
      return identity;
    },
    loadScannerIdentity
  );
}

async function api<T>(path: string, init?: RequestInit): Promise<{ status: number; body: T | null }> {
  const token = await accessToken();
  const resolvedPath = await schoolScopedPath(path, token);
  if (resolvedPath === null) throw new Error("school_context_unavailable");
  const url = getConfig().apiBaseUrl.replace(/\/+$/, "") + resolvedPath;
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      "Content-Type": "application/json",
    },
  });
  let body: T | null = null;
  try {
    body = (await res.json()) as T;
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

export type Contexte = {
  jour: string;
  heure: string;
  classes: Array<{ id: string; nom: string }>;
  cours: Array<{
    id: string;
    nom: string;
    classe_id: string;
    salle: string | null;
    heure_debut: string;
    heure_fin: string;
    actif: boolean;
  }>;
};

export async function getContexte(): Promise<
  { ok: true; data: Contexte } | { ok: false; error: "session" | "reseau" | "serveur" }
> {
  try {
    const { status, body } = await api<Contexte>("/api/scan/context");
    if (status === 401) return { ok: false, error: "session" };
    if (status !== 200 || !body) return { ok: false, error: "serveur" };
    return { ok: true, data: body };
  } catch {
    return { ok: false, error: "reseau" };
  }
}

export type DashboardData = {
  date: string;
  effectif: number;
  presents: number;
  scans: number;
  cours_prevus: Array<{ id: string; nom: string; heure_debut: string; heure_fin: string }>;
  eleves: Array<{
    id: string;
    nom: string;
    code_qr: string;
    presences: Array<{ course_id: string; scanned_at: string }>;
  }>;
};

export async function getDashboard(
  classeId?: string
): Promise<{ ok: true; data: DashboardData } | { ok: false; error: "session" | "reseau" | "serveur" }> {
  try {
    const query = classeId ? `?classe=${encodeURIComponent(classeId)}` : "";
    const { status, body } = await api<DashboardData>("/api/dashboard" + query);
    if (status === 401) return { ok: false, error: "session" };
    if (status !== 200 || !body) return { ok: false, error: "serveur" };
    return { ok: true, data: body };
  } catch {
    return { ok: false, error: "reseau" };
  }
}

/**
 * Prévisualise une carte sans enregistrer de présence.
 * La validation effective reste dans pointer(), après confirmation de l'agent.
 */
export async function previsualiserScan(
  codeQr: string,
  selection?: { coursId: string; coursNom: string; salle?: string }
): Promise<ScanEtat> {
  const payload = {
    code_qr: codeQr.toUpperCase(),
    preview: true,
    ...(selection?.coursId ? { cours: selection.coursId } : {}),
    ...(selection?.salle ? { salle: selection.salle } : {}),
  };
  try {
    const { status, body } = await api<Parameters<typeof mapScanResponse>[1]>("/api/scan", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return mapScanResponse(status, body);
  } catch {
    return { kind: "hors_ligne", fileId: "" };
  }
}

/**
 * Pointage réel. Ne renvoie jamais « confirmée » sans réponse serveur :
 * - réponse 201 → confirmée ;
 * - réseau indisponible / erreur serveur → `hors_ligne` (mis en file EN ATTENTE).
 */
export async function pointer(
  codeQr: string,
  selection?: { coursId: string; coursNom: string; salle?: string }
): Promise<ScanEtat> {
  const payload = {
    code_qr: codeQr.toUpperCase(),
    ...(selection?.coursId ? { cours: selection.coursId } : {}),
    ...(selection?.salle ? { salle: selection.salle } : {}),
  };
  try {
    const { status, body } = await api<Parameters<typeof mapScanResponse>[1]>("/api/scan", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const etat = mapScanResponse(status, body);
    if (etat.kind === "erreur_serveur") {
      // non persisté ici : l'écran décide de la mise en file (voir store/scan.ts)
      return etat;
    }
    return etat;
  } catch {
    return { kind: "hors_ligne", fileId: "" }; // fileId renseigné par le store
  }
}

/** Rejoue un pointage en file (synchronisation). */
export async function rejouerPointage(item: FileItem): Promise<ReplayResult> {
  try {
    if (!item.cours) return "reessayer";
    if (!item.origin) return "contexte_invalide";
    const identity = await identiteScannerCourante();
    if (!identity) return "reessayer";
    if (
      item.origin.userId !== identity.userId ||
      item.origin.schoolSlug !== identity.schoolSlug
    ) return "contexte_invalide";
    const payload = {
      code_qr: item.code_qr,
      cours: item.cours,
      ...(item.salle ? { salle: item.salle } : {}),
    };
    const { status, body } = await api<Parameters<typeof mapScanResponse>[1]>("/api/scan", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return mapReplayScanResponse(status, body);
  } catch {
    return "reessayer";
  }
}

/**
 * Vérifie que l'instance UNIVIA est joignable via sa racine publique.
 * Ce contrôle ne dépend pas des permissions d'un agent et ne lit aucune donnée.
 */
export async function verifierDisponibiliteServeur(): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(getConfig().apiBaseUrl, {
      method: "HEAD",
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
