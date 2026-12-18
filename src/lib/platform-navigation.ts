export type PlatformNavigationItem = {
  href: string;
  label: string;
};

const PLATFORM_NAVIGATION: readonly PlatformNavigationItem[] = [
  { href: "/platform/schools", label: "Vue d’ensemble" },
  { href: "/platform/establishments", label: "Établissements" },
  { href: "/platform/accounts", label: "Comptes utilisateurs" },
  { href: "/platform/plans", label: "Forfaits et modules" },
  { href: "/platform/operations", label: "Abonnements et provisionnement" },
  { href: "/platform/activity", label: "Activité et sécurité" },
];

export function getPlatformNavigation(): PlatformNavigationItem[] {
  return PLATFORM_NAVIGATION.map((item) => ({ ...item }));
}

export function isPlatformNavigationItemActive(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  // The overview route is intentionally exact so it does not capture sibling
  // or future detail destinations under /platform/schools.
  return href !== "/platform/schools" && pathname.startsWith(href + "/");
}

export function getCurrentPlatformNavigationItem(
  pathname: string
): PlatformNavigationItem {
  const navigation = getPlatformNavigation();
  return navigation.find((item) => isPlatformNavigationItemActive(pathname, item.href))
    ?? navigation[0];
}
