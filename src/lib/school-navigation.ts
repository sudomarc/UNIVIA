import { roleCanAccess, type SchoolRole } from "./school-permissions.ts";

export type SchoolNavigationItem = {
  href: string;
  label: string;
};

export type SchoolNavigationSection = {
  label: string;
  icon: "pilotage" | "academic" | "campus" | "finance" | "admin" | "analytics" | "support";
  items: SchoolNavigationItem[];
};

export function getSchoolNavigation(slug: string, role: SchoolRole): SchoolNavigationItem[] {
  if (role === "admissions") {
    return [
      { href: `/${slug}/admissions`, label: "Admissions" },
      { href: `/${slug}/notifications`, label: "Notifications" },
      { href: `/${slug}/support`, label: "Support" },
    ];
  }

  const canManageAcademics = roleCanAccess(role, "academic_write");
  const canManagePersonnel = role === "director" || role === "admin";
  const canManageLmdStructure = role === "director" || role === "admin";

  return [
    { href: `/${slug}/dashboard`, label: "Vue générale" },
    ...(canManageAcademics ? [
      { href: `/${slug}/students`, label: "Élèves" },
      { href: `/${slug}/classes`, label: "Classes & cours" },
      { href: `/${slug}/admissions`, label: "Admissions" },
      ...(canManageLmdStructure ? [{ href: `/${slug}/academic-structure`, label: "Structure LMD" }] : []),
      { href: `/${slug}/attendance`, label: "Présences" },
      { href: `/${slug}/qr-cards`, label: "Cartes QR" },
    ] : []),
    ...(role === "teacher" || canManageAcademics
      ? [{ href: `/${slug}/school-life`, label: role === "teacher" ? "Mon espace pédagogique" : "Scolarité" }]
      : []),
    ...(roleCanAccess(role, "student_finance_read")
      ? [{ href: `/${slug}/accounting`, label: "Comptabilité" }]
      : []),
    ...(roleCanAccess(role, "finance_read")
      ? [{ href: `/${slug}/subscription`, label: "Abonnement" }]
      : []),
    { href: `/${slug}/notifications`, label: "Notifications" },
    { href: `/${slug}/support`, label: "Support" },
    ...(canManagePersonnel
      ? [{ href: `/${slug}/team`, label: "Personnel" }]
      : []),
    ...(role !== "teacher"
      ? [{ href: `/${slug}/reports`, label: "Rapports" }]
      : []),
    ...(canManagePersonnel
      ? [{ href: `/${slug}/settings`, label: "Paramètres" }]
      : []),
  ];
}

/**
 * Regroupe les routes existantes sans créer de destinations fictives.
 * L'ordre et les autorisations restent pilotés par getSchoolNavigation.
 */
export function getSchoolNavigationSections(
  slug: string,
  role: SchoolRole
): SchoolNavigationSection[] {
  const items = getSchoolNavigation(slug, role);
  const groups: SchoolNavigationSection[] = [
    { label: "Pilotage", icon: "pilotage", items: [] },
    { label: "Académique", icon: "academic", items: [] },
    { label: "Vie universitaire", icon: "campus", items: [] },
    { label: "Finances", icon: "finance", items: [] },
    { label: "Administration", icon: "admin", items: [] },
    { label: "Analyses", icon: "analytics", items: [] },
    { label: "Assistance", icon: "support", items: [] },
  ];

  for (const item of items) {
    const section = item.href.endsWith("/dashboard")
      ? "Pilotage"
      : item.href.endsWith("/students") || item.href.endsWith("/classes") || item.href.endsWith("/admissions") || item.href.endsWith("/academic-structure")
        ? "Académique"
        : item.href.endsWith("/attendance") || item.href.endsWith("/qr-cards") || item.href.endsWith("/school-life")
          ? "Vie universitaire"
          : item.href.endsWith("/accounting") || item.href.endsWith("/subscription")
            ? "Finances"
            : item.href.endsWith("/team") || item.href.endsWith("/settings")
              ? "Administration"
              : item.href.endsWith("/reports")
                ? "Analyses"
                : "Assistance";

    groups.find((group) => group.label === section)?.items.push(item);
  }

  return groups.filter((group) => group.items.length > 0);
}

export function isSchoolNavigationItemActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
