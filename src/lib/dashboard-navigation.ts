export type DashboardView =
  | "general"
  | "absences"
  | "classes"
  | "cours"
  | "qr"
  | "gestion-eleves"
  | "gestion-cours"
  | "enseignants"
  | "presences"
  | "developpeur"
  | "utilisateurs"
  | "journal"
  | "jeux-test"
  | "parametres"
  | "securite"
  | "scolarite"
  | "comptabilite";

export type DashboardFilter = "date" | "classe" | "cours";

const DISABLED_DASHBOARD_VIEWS: ReadonlySet<DashboardView> = new Set();

/**
 * Périmètre pilote (décision du 2026-12-11, voir docs/PILOT_SCOPE.md).
 *
 * Ces vues appartiennent à des modules gelés pendant le pilote : leur code,
 * leurs routes et leurs données sont conservés intacts, mais elles sont
 * masquées de la navigation tant que le mode pilote est actif. Le gel n'est
 * pas une suppression : passer NEXT_PUBLIC_UNIVIA_PILOT_MODE=off réaffiche
 * la navigation complète, sans changement de code.
 */
export const PILOT_FROZEN_VIEWS: ReadonlySet<DashboardView> = new Set([
  "enseignants",
  "scolarite",
  "comptabilite",
]);

export const PILOT_MODE: boolean =
  process.env.NEXT_PUBLIC_UNIVIA_PILOT_MODE !== "off";

const DASHBOARD_VIEW_FILTERS: Partial<Record<DashboardView, readonly DashboardFilter[]>> = {
  general: ["date", "classe", "cours"],
  absences: ["date", "classe", "cours"],
  classes: ["date", "classe"],
  cours: ["date", "classe", "cours"],
  qr: ["classe"],
};

export function isDashboardViewEnabled(view: DashboardView): boolean {
  return !DISABLED_DASHBOARD_VIEWS.has(view);
}

export function isPilotFrozenView(view: DashboardView): boolean {
  return PILOT_FROZEN_VIEWS.has(view);
}

/**
 * Une vue gelée reste activée (le module fonctionne et reste testé), elle est
 * seulement invisible dans la navigation du pilote.
 */
export function isDashboardViewVisible(
  view: DashboardView,
  pilotMode: boolean = PILOT_MODE,
): boolean {
  return !pilotMode || !isPilotFrozenView(view);
}

export function getDashboardFilters(view: DashboardView): readonly DashboardFilter[] {
  return DASHBOARD_VIEW_FILTERS[view] ?? [];
}

export function isDeveloperView(view: DashboardView): boolean {
  return view === "developpeur" || view === "utilisateurs" || view === "journal" || view === "jeux-test" || view === "parametres";
}
