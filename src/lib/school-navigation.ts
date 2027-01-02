import { roleCanAccess, type SchoolRole } from "./school-permissions.ts";
import { isFrozenModuleNavigationHref } from "./frozen-modules.ts";

export type SchoolNavigationItem = { href: string; label: string; disabled?: boolean };
export type SchoolNavigationSection = {
  label: string;
  icon: "pilotage" | "academic" | "campus" | "finance" | "admin" | "analytics" | "support";
  items: SchoolNavigationItem[];
};

export function getSchoolNavigation(
  slug: string,
  role: SchoolRole,
  // Mode pilote : la Scolarité reste gelée hors navigation (docs/PILOT_SCOPE.md),
  // son code et sa page existent sans être présentés comme livrés au pilote.
  pilotMode: boolean = process.env.NEXT_PUBLIC_UNIVIA_PILOT_MODE !== "off"
): SchoolNavigationItem[] {
  const academic = roleCanAccess(role, "academic_write");
  const admin = role === "director" || role === "admin";

  const items: SchoolNavigationItem[] = [{ href: `/${slug}/dashboard`, label: "Aujourd’hui" }];

  if (academic && !pilotMode) {
    items.push({ href: `/${slug}/scolarite`, label: "Scolarité" });
  }
  // Grille de saisie des notes (#185) : module post-pilote, gelée hors
  // navigation pendant le pilote comme la Scolarité.
  if ((academic || role === "teacher") && !pilotMode) {
    items.push({ href: `/${slug}/grades`, label: "Notes" });
    items.push({ href: `/${slug}/sessions`, label: "Séances" });
  }
  if (academic) {
    items.push(
      { href: `/${slug}/qr`, label: "QR" },
      { href: `/${slug}/classes`, label: "Classes & cours" },
      { href: `/${slug}/attendance`, label: "Présences" }
    );
  }
  if (role === "teacher") {
    items.push({ href: `/${slug}/school-life`, label: "Mon espace pédagogique" });
  }
  if (roleCanAccess(role, "student_finance_read")) {
    items.push({ href: `/${slug}/accounting`, label: "Comptabilité" });
  }
  if (admin) {
    items.push({ href: `/${slug}/team`, label: "Équipe" });
  }
  // Rapports (#588) : les KPI y vivent, l'accueil ne montre que la
  // file. Agent de pointage exclu : périmètre scan uniquement, aucun
  // rapport (garde existante). Autres rôles : capacités revérifiées
  // par la page et les API.
  if (role !== "attendance_agent") {
    items.push({ href: `/${slug}/reports`, label: "Rapports" });
  }
  items.push({ href: `/${slug}/support`, label: "Support" });

  // #594 — aucun module gelé dans la navigation quotidienne, même si une
  // entrée était ajoutée par erreur ou par un mode avancé.
  return items.filter((item) => !isFrozenModuleNavigationHref(item.href));
}

export function getSchoolNavigationSections(
  slug: string,
  role: SchoolRole,
  pilotMode?: boolean,
  extraItems: SchoolNavigationItem[] = []
): SchoolNavigationSection[] {
  const groups: SchoolNavigationSection[] = [
    { label: "Pilotage", icon: "pilotage", items: [] },
    { label: "Gestion académique", icon: "academic", items: [] },
    { label: "Présences", icon: "campus", items: [] },
    { label: "Finances", icon: "finance", items: [] },
    { label: "Administration", icon: "admin", items: [] },
    { label: "Rapports", icon: "analytics", items: [] },
    { label: "Assistance", icon: "support", items: [] },
  ];

  for (const item of [
    ...getSchoolNavigation(slug, role, pilotMode),
    // #594 : même les entrées supplémentaires ne réintroduisent pas un
    // module gelé dans la navigation.
    ...extraItems.filter((item) => !isFrozenModuleNavigationHref(item.href)),
  ]) {
    const href = item.href;
    let section: SchoolNavigationSection["label"];
    if (href.endsWith("/dashboard")) section = "Pilotage";
    else if (href.endsWith("/qr") || href.endsWith("/classes") || href.endsWith("/scolarite") || href.endsWith("/grades") || href.endsWith("/sessions") || href.endsWith("/admissions") || href.endsWith("/academic-structure") || href.endsWith("/school-life")) section = "Gestion académique";
    else if (href.endsWith("/attendance") || href.endsWith("/school-life")) section = "Présences";
    else if (href.endsWith("/accounting")) section = "Finances";
    else if (href.endsWith("/team")) section = "Administration";
    else if (href.endsWith("/reports")) section = "Rapports";
    else section = "Assistance";

    const targetGroup = groups.find((g) => g.label === section);
    if (targetGroup) targetGroup.items.push(item);
  }

  return groups.filter((g) => g.items.length > 0);
}

/**
 * Espaces de travail (disposition 2, tranche 1) : le rail du shell.
 * Dérivés de la navigation du rôle — aucune entrée ajoutée, aucune
 * retirée, modules gelés toujours exclus. Le scanner QR vit dans
 * l'espace Présence (le geste du portail), pas dans l'académique.
 */
export type SchoolWorkspaceId =
  | "pilotage"
  | "academique"
  | "presence"
  | "finances"
  | "administration"
  | "rapports"
  | "assistance";

export type SchoolWorkspace = {
  id: SchoolWorkspaceId;
  label: string;
  icon: SchoolNavigationSection["icon"];
  items: SchoolNavigationItem[];
};

const WORKSPACE_ORDER: readonly {
  id: SchoolWorkspaceId;
  label: string;
  icon: SchoolNavigationSection["icon"];
  suffixes: readonly string[];
}[] = [
  { id: "pilotage", label: "Pilotage", icon: "pilotage", suffixes: ["dashboard"] },
  {
    id: "academique",
    label: "Élèves & académique",
    icon: "academic",
    suffixes: ["scolarite", "grades", "sessions", "classes", "admissions", "academic-structure", "school-life", "timetable", "teachers"],
  },
  { id: "presence", label: "Présence", icon: "campus", suffixes: ["attendance", "qr"] },
  { id: "finances", label: "Finances", icon: "finance", suffixes: ["accounting"] },
  { id: "administration", label: "Administration", icon: "admin", suffixes: ["team", "settings", "account", "subscription"] },
  { id: "rapports", label: "Rapports", icon: "analytics", suffixes: ["reports"] },
  { id: "assistance", label: "Assistance", icon: "support", suffixes: ["support", "notifications"] },
];

function hrefSuffix(href: string): string {
  return href.split("/").filter(Boolean).pop() ?? "";
}

export function getSchoolWorkspaces(
  slug: string,
  role: SchoolRole,
  pilotMode?: boolean,
  extraItems: SchoolNavigationItem[] = []
): SchoolWorkspace[] {
  const seen = new Set<string>();
  const items = [
    ...getSchoolNavigation(slug, role, pilotMode),
    ...extraItems.filter((item) => !isFrozenModuleNavigationHref(item.href)),
  ].filter((item) => {
    if (seen.has(item.href)) return false;
    seen.add(item.href);
    return true;
  });

  const byId = new Map<SchoolWorkspaceId, SchoolNavigationItem[]>();
  for (const item of items) {
    const suffix = hrefSuffix(item.href);
    const workspace =
      WORKSPACE_ORDER.find((candidate) => candidate.suffixes.includes(suffix)) ??
      // Route inconnue du rail : elle reste visible en Assistance
      // plutôt que de disparaître de la navigation.
      WORKSPACE_ORDER[WORKSPACE_ORDER.length - 1];
    const bucket = byId.get(workspace.id) ?? [];
    bucket.push(item);
    byId.set(workspace.id, bucket);
  }

  return WORKSPACE_ORDER.filter((workspace) => byId.has(workspace.id)).map(
    (workspace) => ({
      id: workspace.id,
      label: workspace.label,
      icon: workspace.icon,
      items: byId.get(workspace.id) ?? [],
    })
  );
}

/** Espace contenant la page courante, ou null (Paramètres, Mon compte…). */
export function workspaceForPathname(
  workspaces: readonly SchoolWorkspace[],
  pathname: string
): SchoolWorkspace | null {
  return (
    workspaces.find((workspace) =>
      workspace.items.some((item) => isSchoolNavigationItemActive(pathname, item.href))
    ) ?? null
  );
}

export function isSchoolNavigationItemActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr")
    .trim();
}

/**
 * Recherche de pages accessibles (#593) : le menu « Plus » et la recherche
 * Ctrl-K retrouvent tout item de la navigation du rôle, sans accent ni casse.
 */
export function searchSchoolNavigation(
  items: readonly SchoolNavigationItem[],
  query: string
): SchoolNavigationItem[] {
  const needle = normalizeSearchText(query);
  return items.filter(
    (item) => !item.disabled && (!needle || normalizeSearchText(item.label).includes(needle))
  );
}
/**
 * Navigation quotidienne (#593) : 4-5 entrées visibles maximum par
 * rôle, choisies selon sa journée ; le reste vit dans le menu « Plus »
 * et la recherche, sans perte de fonctionnalité. L'ordre de priorité
 * est par rôle ; tout item non prioritaire part en secondaire.
 */
const DAILY_PRIORITY: Record<SchoolRole, readonly string[]> = {
  director: ["dashboard", "attendance", "admissions", "classes", "reports"],
  admin: ["dashboard", "scolarite", "attendance", "team", "reports"],
  registrar: ["dashboard", "scolarite", "qr", "classes", "attendance"],
  accountant: ["dashboard", "accounting", "reports", "support"],
  teacher: ["dashboard", "school-life", "grades", "sessions", "attendance"],
  admissions: ["dashboard", "admissions", "reports", "support"],
  attendance_agent: ["dashboard", "attendance", "qr", "reports"],
};

export const DAILY_NAV_MAX = 5;

export function splitDailyNavigation(
  items: readonly SchoolNavigationItem[],
  role: SchoolRole
): { primary: SchoolNavigationItem[]; secondary: SchoolNavigationItem[] } {
  const suffix = (href: string) => href.split("/").filter(Boolean).pop() ?? "";
  const priority = DAILY_PRIORITY[role];
  const rank = (item: SchoolNavigationItem) => {
    const index = priority.indexOf(suffix(item.href));
    return index === -1 ? priority.length : index;
  };
  const sorted = [...items].sort((a, b) => rank(a) - rank(b));
  const primary = sorted.slice(0, DAILY_NAV_MAX);
  const primaryHrefs = new Set(primary.map((item) => item.href));
  return {
    primary,
    secondary: items.filter((item) => !primaryHrefs.has(item.href)),
  };
}

/**
 * Utilitaires de compte (hub Paramètres, 2026-12-30) : hors navigation
 * quotidienne, mais retrouvables dans la recherche Ctrl-K et le menu
 * compte. Mon compte pour tous les rôles staff ; Paramètres pour
 * director/admin/accountant/registrar (les autres y sont redirigés
 * vers Mon compte). Comptes et Abonnement vivent dans le hub.
 */
export function getSchoolUtilityNavigation(
  slug: string,
  role: SchoolRole
): SchoolNavigationItem[] {
  // Paramètres pour tous les rôles staff ; le hub filtre les sections
  // par rôle, personne ne voit les réglages des autres postes.
  void role;
  return [
    { href: `/${slug}/account`, label: "Mon compte" },
    { href: `/${slug}/settings`, label: "Paramètres" },
  ];
}

/**
 * Fil d'Ariane des écrans hors navigation quotidienne : les anciennes
 * routes Comptes/Abonnement redirigent vers le hub, leur libellé reste
 * « Paramètres » si elles sont atteintes avant redirection.
 */
export function schoolBreadcrumbLabel(pathname: string): string | null {
  if (pathname.endsWith("/settings")) return "Paramètres";
  if (pathname.endsWith("/account")) return "Mon compte";
  if (pathname.endsWith("/team")) return "Paramètres";
  if (pathname.endsWith("/subscription")) return "Paramètres";
  if (pathname.endsWith("/notifications")) return "Notifications";
  return null;
}
