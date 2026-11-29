import { roleCanAccess, type SchoolRole } from "@/lib/school-permissions";

export type SchoolNavigationItem = {
  href: string;
  label: string;
};

export function getSchoolNavigation(slug: string, role: SchoolRole): SchoolNavigationItem[] {
  const canManageAcademics = roleCanAccess(role, "academic_write");
  const canManagePersonnel = role === "dev" || role === "director" || role === "admin";

  return [
    { href: `/${slug}/dashboard`, label: "Vue générale" },
    ...(canManageAcademics ? [
      { href: `/${slug}/students`, label: "Élèves" },
      { href: `/${slug}/classes`, label: "Classes & cours" },
      { href: `/${slug}/attendance`, label: "Présences" },
      { href: `/${slug}/qr-cards`, label: "Cartes QR" },
    ] : []),
    ...(role === "teacher" || canManageAcademics
      ? [{ href: `/${slug}/school-life`, label: role === "teacher" ? "Mon espace pédagogique" : "Scolarité" }]
      : []),
    ...(roleCanAccess(role, "finance_read")
      ? [{ href: `/${slug}/accounting`, label: "Comptabilité" }]
      : []),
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

export function isSchoolNavigationItemActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
