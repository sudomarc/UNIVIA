/**
 * Client API de l'app mobile — réutilise les endpoints du backend Next.js
 * existants (aucune logique métier dupliquée) :
 *   GET  /api/scan/context   — classes + cours du jour (Conakry)
 *   GET  /api/dashboard      — compteur réel du cours
 *   POST /api/scan           — pointage (validation serveur)
 * Session : `Authorization: Bearer <jwt>` Supabase (les cookies web ne
 * s'appliquent pas à React Native).
 */

import { accessToken } from "./auth";
import { mapScanResponse, type ScanEtat } from "../lib/scanStatus";
import type { FileItem } from "../lib/queue";
import { getConfig } from "../lib/configStore";

let contextToken: string | null = null;
let contextResolved = false;
let contextSchoolSlug: string | null = null;

async function schoolScopedPath(path: string, token: string | null): Promise<string> {
  const queryIndex = path.search(/[?#]/);
  const pathname = queryIndex < 0 ? path : path.slice(0, queryIndex);
  const suffix = queryIndex < 0 ? "" : path.slice(queryIndex);
  const routes: Record<string, string> = {
    "/api/scan/context": "/scan/context",
    "/api/scan": "/scan",
    "/api/dashboard": "/scan/dashboard",
  };
  const tenantRoute = routes[pathname];
  if (!tenantRoute || !token) return path;

  if (!contextResolved || contextToken !== token) {
    contextToken = token;
    contextResolved = false;
    contextSchoolSlug = null;
    try {
      const base = getConfig().apiBaseUrl.replace(/\/+$/, "");
      const response = await fetch(base + "/api/auth/context", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (response.ok) {
        const account = await response.json() as {
          school?: { slug?: unknown } | null;
        };
        const slug = account.school?.slug;
        if (typeof slug === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
          contextSchoolSlug = slug;
        }
        contextResolved = true;
      }
    } catch {
      // Keep the legacy route when the context endpoint is unreachable.
    }
  }

  return contextSchoolSlug
    ? `/api/schools/${encodeURIComponent(contextSchoolSlug)}${tenantRoute}${suffix}`
    : path;
}

async function api<T>(path: string, init?: RequestInit): Promise<{ status: number; body: T | null }> {
  const token = await accessToken();
  const resolvedPath = await schoolScopedPath(path, token);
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
export async function rejouerPointage(item: FileItem): Promise<"confirme" | "doublon" | "rejete_definitif" | "reessayer"> {
  try {
    if (!item.cours) return "reessayer";
    const payload = {
      code_qr: item.code_qr,
      cours: item.cours,
      ...(item.salle ? { salle: item.salle } : {}),
    };
    const { status, body } = await api<Parameters<typeof mapScanResponse>[1]>("/api/scan", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (status === 201) return "confirme";
    const err = (body as { error?: string } | null)?.error;
    if (err === "doublon") return "doublon";
    // Aligné sur le contrat serveur : seul qr_invalide est un rejet définitif.
    if (err === "qr_invalide") return "rejete_definitif";
    return "reessayer";
  } catch {
    return "reessayer";
  }
}

/**
 * Vérifie que l'instance VerifyCheck est joignable via sa racine publique.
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
