import { roleCanAccess, type SchoolRole } from "./school-permissions.ts";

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
  if (role !== "teacher" && role !== "admissions" && role !== "attendance_agent") {
    items.push({ href: `/${slug}/reports`, label: "Rapports" });
  }
  items.push({ href: `/${slug}/support`, label: "Support" });

  return items;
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

  for (const item of [...getSchoolNavigation(slug, role, pilotMode), ...extraItems]) {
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

export function isSchoolNavigationItemActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}