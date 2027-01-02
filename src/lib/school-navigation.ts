import { roleCanAccess, type SchoolRole } from "./school-permissions.ts";
import { isFrozenModuleNavigationHref } from "./frozen-modules.ts";

export type SchoolNavigationItem = { href: string; label: string; disabled?: boolean };
export type SchoolNavigationSection = {
  label: string;
  icon: "pilotage" | "academic" | "campus" | "finance" | "admin" | "analytics" | "support";
  items: SchoolNavigationItem[];
};

/**
 * Navigation du rôle : chaque entrée correspond à une page dont la
 * garde serveur accepte ce rôle (audit incohérences 2027-01-02).
 * Aucun écran atteignable ne doit rester orphelin, et aucune entrée
 * ne doit mener à une page qui redirige ce rôle ailleurs :
 * - Admissions (admissions_read) : direction, administration, admissions.
 *   Le rôle admissions n'a pas d'entrée Aujourd'hui : /dashboard le
 *   redirige vers /admissions, son accueil est Admissions.
 * - Structure LMD : direction/administration (garde de la page).
 * - Emploi du temps (academic_read) : direction, administration,
 *   scolarité.
 * - Frais scolaires (/school-life hors enseignant) : direction,
 *   administration, scolarité. L'enseignant y voit son espace
 *   pédagogique ; l'agent de pointage en est redirigé (frais hors
 *   de son périmètre scan).
 * - Paie enseignants (/teachers/payroll, finance_read) : direction,
 *   administration, comptabilité — espace Finances.
 * - Présences : scolarité académique, enseignant (ses cours) et
 *   agent de pointage (attendance_scan, cours affectés uniquement).
 * - Équipe : espace de travail de la barre latérale (/team), gestion
 *   quotidienne des comptes et rôles. Un seul domicile (décision
 *   Patrick 2027-01-02) : pas de section Équipe dans Paramètres,
 *   aucun raccourci.
 */
export function getSchoolNavigation(
  slug: string,
  role: SchoolRole,
  // Mode pilote : la Scolarité reste gelée hors navigation (docs/PILOT_SCOPE.md),
  // son code et sa page existent sans être présentés comme livrés au pilote.
  pilotMode: boolean = process.env.NEXT_PUBLIC_UNIVIA_PILOT_MODE !== "off"
): SchoolNavigationItem[] {
  const academic = roleCanAccess(role, "academic_write");
  const admin = role === "director" || role === "admin";

  const items: SchoolNavigationItem[] = [];
  if (role !== "admissions") {
    items.push({ href: `/${slug}/dashboard`, label: "Aujourd’hui" });
  }

  if (academic && !pilotMode) {
    items.push({ href: `/${slug}/scolarite`, label: "Scolarité" });
  }
  // Grille de saisie des notes (#185) : module post-pilote, gelée hors
  // navigation pendant le pilote comme la Scolarité.
  if ((academic || role === "teacher") && !pilotMode) {
    items.push({ href: `/${slug}/grades`, label: "Notes" });
    items.push({ href: `/${slug}/sessions`, label: "Séances" });
  }
  if (roleCanAccess(role, "admissions_read")) {
    items.push({ href: `/${slug}/admissions`, label: "Admissions" });
  }
  if (academic) {
    items.push(
      { href: `/${slug}/qr`, label: "QR" },
      { href: `/${slug}/classes`, label: "Classes & cours" },
      { href: `/${slug}/attendance`, label: "Présences" }
    );
  }
  if (role === "teacher") {
    items.push(
      { href: `/${slug}/school-life`, label: "Mon espace pédagogique" },
      { href: `/${slug}/attendance`, label: "Présences" }
    );
  }
  if (roleCanAccess(role, "attendance_scan") && role === "attendance_agent") {
    items.push({ href: `/${slug}/attendance`, label: "Présences" });
  }
  if (roleCanAccess(role, "academic_read")) {
    items.push({ href: `/${slug}/timetable`, label: "Emploi du temps" });
  }
  if (admin || role === "registrar") {
    items.push({ href: `/${slug}/school-life`, label: "Frais scolaires" });
  }
  if (admin) {
    items.push({ href: `/${slug}/academic-structure`, label: "Structure LMD" });
  }
  if (roleCanAccess(role, "student_finance_read")) {
    items.push({ href: `/${slug}/accounting`, label: "Comptabilité" });
  }
  if (roleCanAccess(role, "finance_read")) {
    items.push({ href: `/${slug}/teachers/payroll`, label: "Paie enseignants" });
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

/**
 * Espaces de travail (disposition 2, tranche 1) : le rail du shell.
 * Dérivés de la navigation du rôle — aucune entrée ajoutée, aucune
 * retirée, modules gelés toujours exclus. Le scanner QR vit dans
 * l'espace Présence (le geste du portail), pas dans l'académique.
 * La paie enseignants vit en Finances, pas en académique.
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
    suffixes: ["scolarite", "grades", "sessions", "classes", "admissions", "academic-structure", "school-life", "timetable"],
  },
  { id: "presence", label: "Présence", icon: "campus", suffixes: ["attendance", "qr"] },
  { id: "finances", label: "Finances", icon: "finance", suffixes: ["accounting", "payroll"] },
  { id: "administration", label: "Administration", icon: "admin", suffixes: ["team", "settings", "account", "subscription"] },
  { id: "rapports", label: "Rapports", icon: "analytics", suffixes: ["reports"] },
  { id: "assistance", label: "Assistance", icon: "support", suffixes: ["support", "notifications"] },
];

/** Dernier segment du chemin, query ignorée (settings?section=licence → settings). */
export function hrefSuffix(href: string): string {
  return href.split("?")[0].split("/").filter(Boolean).pop() ?? "";
}

export function getSchoolWorkspaces(
  slug: string,
  role: SchoolRole,
  pilotMode?: boolean
): SchoolWorkspace[] {
  const seen = new Set<string>();
  const items = getSchoolNavigation(slug, role, pilotMode).filter((item) => {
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

/**
 * Espace contenant la page courante. Les écrans utilitaires hors
 * navigation quotidienne (Paramètres, Mon compte, Notifications,
 * anciennes routes Équipe/Abonnement) retrouvent leur espace par
 * suffixe quand le rôle en a un, pour un fil d'Ariane correct ;
 * sinon null.
 */
export function workspaceForPathname(
  workspaces: readonly SchoolWorkspace[],
  pathname: string
): SchoolWorkspace | null {
  const direct = workspaces.find((workspace) =>
    workspace.items.some((item) => isSchoolNavigationItemActive(pathname, item.href))
  );
  if (direct) return direct;
  const suffix = hrefSuffix(pathname);
  const owner = WORKSPACE_ORDER.find((candidate) =>
    candidate.suffixes.includes(suffix)
  );
  if (!owner) return null;
  return workspaces.find((workspace) => workspace.id === owner.id) ?? null;
}

export function isSchoolNavigationItemActive(pathname: string, href: string): boolean {
  const base = href.split("?")[0];
  return pathname === base || pathname.startsWith(`${base}/`);
}

/**
 * Utilitaires : Mon compte (personnel : profil, mot de passe, thème,
 * préférences de notifications) pour tous les rôles staff. Paramètres
 * (réglages de l'établissement seulement) uniquement pour les rôles
 * qui ont une section du hub : direction, administration, comptabilité
 * (licence/données), scolarité (année). Chaque fonction a exactement
 * un domicile (2027-01-02) : Équipe en barre latérale, personnel dans
 * Mon compte, établissement dans Paramètres.
 */
export function getSchoolUtilityNavigation(
  slug: string,
  role: SchoolRole
): SchoolNavigationItem[] {
  const items: SchoolNavigationItem[] = [
    { href: `/${slug}/account`, label: "Mon compte" },
  ];
  if (
    role === "director" ||
    role === "admin" ||
    role === "accountant" ||
    role === "registrar"
  ) {
    items.push({ href: `/${slug}/settings`, label: "Paramètres" });
  }
  return items;
}

/**
 * Section du hub Paramètres qui correspond au poste du rôle :
 * la commande « Paramètres » ouvre directement la section utile
 * (mêmes règles de visibilité que SettingsHub), pas un hub générique
 * dont la première section serait hors rôle.
 */
export function settingsSectionForRole(role: SchoolRole): string {
  switch (role) {
    case "director":
    case "admin":
      return "etablissement";
    case "accountant":
      return "licence";
    case "registrar":
      return "annee";
    default:
      // Rôles sans section du hub : pas d'entrée Paramètres du tout.
      return "etablissement";
  }
}

/**
 * Fil d'Ariane des écrans hors navigation quotidienne. L'ancienne
 * route Abonnement redirige vers le hub (licence) ; Équipe est une
 * vraie page de la barre latérale.
 */
export function schoolBreadcrumbLabel(pathname: string): string | null {
  if (pathname.endsWith("/settings")) return "Paramètres";
  if (pathname.endsWith("/account")) return "Mon compte";
  if (pathname.endsWith("/team")) return "Équipe";
  if (pathname.endsWith("/subscription")) return "Paramètres";
  if (pathname.endsWith("/notifications")) return "Notifications";
  return null;
}
