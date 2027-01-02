/**
 * Reprise « où tu étais » + actions épinglées (disposition 2,
 * tranche 5). Le dernier écran visité est gardé localement, par
 * utilisateur et par établissement (clé hachée, jamais l'e-mail en
 * clair, comme le thème). On ne stocke que le chemin d'un écran de
 * la navigation du rôle : jamais de query (aucun identifiant
 * d'élève), jamais un écran hors rôle ou un module gelé — la
 * relecture valide le chemin contre la navigation actuelle et
 * reprend le libellé de la navigation, pas celui stocké.
 */
import type { SchoolNavigationItem } from "./school-navigation.ts";
import type { SchoolRole } from "./school-permissions.ts";

export type ResumeEntry = {
  href: string;
  label: string;
  workspace: string;
  at: number;
};

/** Au-delà, « où tu étais » n'a plus de sens : on repart propre. */
export const RESUME_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function hashKey(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Clé de stockage par compte + établissement. Sans compte connu
 * (appareil partagé, avant connexion), aucune reprise : on ne
 * montre jamais l'écran du compte précédent.
 */
export function resumeStorageKey(
  email: string | null | undefined,
  slug: string
): string | null {
  const normalized = email?.trim().toLocaleLowerCase("fr");
  if (!normalized || !slug) return null;
  return `univia-resume:${hashKey(`${normalized}|${slug}`)}`;
}

function hrefSuffix(href: string): string {
  return href.split("/").filter(Boolean).pop() ?? "";
}

/**
 * Écran reprenable : présent tel quel dans la navigation autorisée
 * du rôle, et différent d'Aujourd'hui (la reprise vit dans
 * Pilotage, elle ne doit pas boucler sur elle-même).
 */
export function resumeItemForPathname(
  pathname: string,
  allowedItems: readonly SchoolNavigationItem[]
): SchoolNavigationItem | null {
  const item = allowedItems.find(
    (candidate) => !candidate.disabled && candidate.href === pathname
  );
  if (!item || hrefSuffix(item.href) === "dashboard") return null;
  return item;
}

export function serializeResume(entry: ResumeEntry): string {
  return JSON.stringify(entry);
}

/**
 * Relecture défensive : JSON malformé, chemin hors navigation
 * actuelle (rôle changé, module gelé, autre établissement), entrée
 * trop vieille ou datée dans le futur → aucune reprise.
 */
export function parseResume(
  raw: string | null | undefined,
  allowedItems: readonly SchoolNavigationItem[],
  now: number = Date.now()
): ResumeEntry | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.href !== "string" || typeof record.at !== "number") {
    return null;
  }
  if (!Number.isFinite(record.at) || record.at > now) return null;
  if (now - record.at > RESUME_MAX_AGE_MS) return null;
  const item = resumeItemForPathname(record.href, allowedItems);
  if (!item) return null;
  return {
    href: item.href,
    label: item.label,
    workspace:
      typeof record.workspace === "string"
        ? record.workspace.slice(0, 60)
        : "",
    at: record.at,
  };
}

/**
 * Actions épinglées par rôle : les gestes quotidiens du poste,
 * dans l'ordre de sa journée. Filtrées par la navigation réelle du
 * rôle (pilote, modules gelés) : jamais une action hors rôle.
 */
const PINNED_SUFFIXES: Record<SchoolRole, readonly string[]> = {
  director: ["attendance", "classes", "admissions", "reports"],
  admin: ["attendance", "team", "classes", "reports"],
  registrar: ["qr", "classes", "attendance", "admissions"],
  accountant: ["accounting", "reports", "support"],
  teacher: ["school-life", "sessions", "grades", "attendance"],
  admissions: ["admissions", "reports", "support"],
  // Son scanner vit sur Aujourd'hui (Présences/QR le redirigent).
  attendance_agent: ["dashboard", "support"],
};

export function pinnedActions(
  role: SchoolRole,
  items: readonly SchoolNavigationItem[]
): SchoolNavigationItem[] {
  const bySuffix = new Map(
    items
      .filter((item) => !item.disabled)
      .map((item) => [hrefSuffix(item.href), item])
  );
  return PINNED_SUFFIXES[role]
    .map((suffix) => bySuffix.get(suffix))
    .filter((item): item is SchoolNavigationItem => Boolean(item));
}
