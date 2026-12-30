"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  getSchoolNavigation,
  getSchoolUtilityNavigation,
  isSchoolNavigationItemActive,
  schoolBreadcrumbLabel,
  searchSchoolNavigation,
  splitDailyNavigation,
  type SchoolNavigationItem,
} from "@/lib/school-navigation";
import type { SchoolRole } from "@/lib/school-permissions";
import { Button } from "@/components/ui/Button";
import styles from "./SchoolShell.module.css";
import UniviaLogo from "@/components/brand/UniviaLogo";

type Props = {
  children: ReactNode;
  schoolName: string;
  slug: string;
  role: SchoolRole;
  email: string | null;
  /**
   * Mode démo (parité démo = app) : navigation interne interceptée par
   * l'hôte démo au lieu du routeur, aucun appel réseau réel. Sans ces
   * props, le comportement de l'application est inchangé.
   */
  currentPath?: string;
  onNavigate?: (href: string) => void;
  pilotMode?: boolean;
  extraNavigation?: SchoolNavigationItem[];
  demoMode?: boolean;
};

type NotificationPreviewRow = {
  id: string;
  title: string;
  body: string;
  priority: "low" | "normal" | "high" | "urgent";
  status: string;
  action_url: string | null;
  created_at: string;
};

type NavigationIconName =
  | "dashboard"
  | "qr"
  | "admissions"
  | "academic-structure"
  | "classes"
  | "attendance"
  | "school-life"
  | "accounting"
  | "subscription"
  | "support"
  | "team"
  | "reports"
  | "settings"
  | "menu";

const ROLE_LABEL: Record<SchoolRole, string> = {
  director: "Directeur",
  admin: "Administrateur",
  accountant: "Comptable",
  registrar: "Responsable scolarité",
  teacher: "Enseignant",
  admissions: "Admissions",
  attendance_agent: "Agent de pointage",
};

function NavigationIcon({ name }: { name: NavigationIconName }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  switch (name) {
    case "dashboard":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="8" height="8" rx="1.5" />
          <rect x="14" y="3" width="7" height="5" rx="1.5" />
          <rect x="14" y="11" width="7" height="10" rx="1.5" />
          <rect x="3" y="14" width="8" height="7" rx="1.5" />
        </svg>
      );
    case "qr":
      return (
        <svg {...common}>
          <rect x="3" y="4" width="8" height="16" rx="1" />
          <rect x="13" y="4" width="8" height="16" rx="1" />
          <path d="M7 8h4v4H7zM17 8h2m-2 4h2M7 16h10" />
        </svg>
      );
    case "admissions":
      return (
        <svg {...common}>
          <path d="m3 9 9-5 9 5-9 5-9-5Z" />
          <path d="M7 12v5c3.2 2.4 6.8 2.4 10 0v-5m5-3v7" />
          <path d="m9 10 2 2 4-4" />
        </svg>
      );
    case "academic-structure":
      return (
        <svg {...common}>
          <rect x="3" y="4" width="7" height="6" rx="1" />
          <rect x="14" y="4" width="7" height="6" rx="1" />
          <rect x="8.5" y="15" width="7" height="6" rx="1" />
          <path d="M6.5 10v2.5h11V10M12 12.5V15" />
        </svg>
      );
    case "classes":
      return (
        <svg {...common}>
          <path d="M4 21V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v15M2 21h20M9 8h1m4 0h1M9 12h1m4 0h1M10 21v-5h4v5" />
        </svg>
      );
    case "attendance":
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="17" rx="2" />
          <path d="M8 2v4m8-4v4M3 10h18m-11 5 2 2 4-4" />
        </svg>
      );
    case "school-life":
      return (
        <svg {...common}>
          <path d="m3 9 9-5 9 5-9 5-9-5Z" />
          <path d="M7 12v5c3 2.5 7 2.5 10 0v-5m5-3v7" />
        </svg>
      );
    case "accounting":
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M3 10h18m-13 5h4" />
        </svg>
      );
    case "subscription":
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M3 10h18m-13 5h5" />
        </svg>
      );
    case "support":
      return (
        <svg {...common}>
          <path d="M4 13v-2a8 8 0 0 1 16 0v2" />
          <rect x="3" y="12" width="4" height="7" rx="2" />
          <rect x="17" y="12" width="4" height="7" rx="2" />
          <path d="M17 20h-5" />
        </svg>
      );
    case "team":
      return (
        <svg {...common}>
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1m1-12a3 3 0 0 1 0 6m2 1a4 4 0 0 1 3 4v1" />
        </svg>
      );
    case "reports":
      return (
        <svg {...common}>
          <path d="M4 20V4m0 16h17M8 16l4-5 3 2 5-7" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.5.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.5-.9l-1.7.6-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.8l-1.4-1.1 1.4-2.4 1.7.6a8 8 0 0 1 1.5-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.5.9l1.7-.6 1.4 2.4-1.4 1.1a7 7 0 0 1 0 1.8Z" />
        </svg>
      );
    case "menu":
      return <svg {...common}><path d="M4 6h16M4 12h16M4 18h16" /></svg>;
  }
}

function itemIcon(href: string): NavigationIconName {
  if (href.endsWith("/dashboard")) return "dashboard";
  if (href.endsWith("/qr")) return "qr";
  if (href.endsWith("/admissions")) return "admissions";
  if (href.endsWith("/academic-structure")) return "academic-structure";
  if (href.endsWith("/classes")) return "classes";
  if (href.endsWith("/attendance")) return "attendance";
  if (href.endsWith("/school-life")) return "school-life";
  if (href.endsWith("/accounting")) return "accounting";
  if (href.endsWith("/subscription")) return "subscription";
  if (href.endsWith("/team")) return "team";
  if (href.endsWith("/reports")) return "reports";
  if (href.endsWith("/settings")) return "settings";
  if (href.endsWith("/account")) return "team";
  if (href.endsWith("/support")) return "support";
  return "support";
}

export default function SchoolShell({
  children,
  schoolName,
  slug,
  role,
  email,
  currentPath,
  onNavigate,
  pilotMode,
  extraNavigation,
  demoMode = false,
}: Props) {
  const routerPathname = usePathname();
  const pathname = currentPath ?? routerPathname;
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationRows, setNotificationRows] = useState<NotificationPreviewRow[] | null>(null);
  const [notificationLoading, setNotificationLoading] = useState(false);
  const [notificationError, setNotificationError] = useState("");
  const [notificationBusyId, setNotificationBusyId] = useState<string | null>(null);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((open) => !open);
        setSearchQuery("");
      }
      if (event.key === "Escape") {
        setSearchOpen(false);
        setAccountMenuOpen(false);
        setNotificationsOpen(false);
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const [pending, setPending] = useState<{ href: string; from: string } | null>(null);
  const pendingHref = pending && pending.from === pathname ? pending.href : null;
  const setPendingHref = (href: string) => setPending({ href, from: pathname });
  const navigation = [
    ...getSchoolNavigation(slug, role, pilotMode),
    ...(extraNavigation ?? []),
  ];
  // Navigation quotidienne (#593) : 4-5 entrées du rôle, reste en
  // menu « Plus » et recherche. Aucune fonctionnalité retirée.
  const { primary: primaryNav, secondary: secondaryNav } = splitDailyNavigation(navigation, role);
  // En démo, l'hôte intercepte les liens du shell pour rester dans la
  // démo (état écran local) ; dans l'app, les liens Next restent natifs.
  const navClick = (href: string, close?: () => void) => (event: { preventDefault: () => void }) => {
    close?.();
    if (onNavigate) {
      event.preventDefault();
      onNavigate(href);
    }
  };
  const current = navigation.find((item) => isSchoolNavigationItemActive(pathname, item.href)) ?? navigation[0];
  // Hub Paramètres / Mon compte / anciennes routes fusionnées : libellé
  // d'en-tête correct même hors navigation quotidienne.
  const currentLabel = schoolBreadcrumbLabel(pathname) ?? current.label;
  // Recherche : navigation du rôle + utilitaires (Mon compte, Paramètres).
  const utilityNavigation = getSchoolUtilityNavigation(slug, role);
  const searchResults = searchSchoolNavigation(
    [...navigation, ...utilityNavigation.filter((item) => !navigation.some((nav) => nav.href === item.href))],
    searchQuery
  );
  const canOpenSettings =
    role === "director" || role === "admin" || role === "accountant" || role === "registrar";
  const unreadPreviewCount = notificationRows?.filter((item) => item.status !== "read" && item.status !== "archived").length ?? 0;

  async function loadNotificationPreview() {
    setNotificationLoading(true);
    setNotificationError("");
    try {
      const response = await fetch("/api/notifications?limit=6&offset=0", {
        credentials: "same-origin",
        cache: "no-store",
      });
      const payload = await response.json().catch(() => ({})) as { notifications?: NotificationPreviewRow[]; error?: string };
      if (!response.ok || !Array.isArray(payload.notifications)) {
        throw new Error(payload.error ?? "notifications_indisponibles");
      }
      setNotificationRows(payload.notifications);
    } catch {
      setNotificationError("Notifications indisponibles.");
    } finally {
      setNotificationLoading(false);
    }
  }

  function toggleNotifications() {
    const willOpen = !notificationsOpen;
    setNotificationsOpen(willOpen);
    setAccountMenuOpen(false);
    if (willOpen && notificationRows === null && !notificationLoading) {
      void loadNotificationPreview();
    }
  }

  async function markPreviewNotificationRead(id: string) {
    if (notificationBusyId) return;
    setNotificationBusyId(id);
    setNotificationError("");
    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "read", ids: [id] }),
      });
      if (!response.ok) throw new Error("action_impossible");
      setNotificationRows((items) => items?.map((item) => item.id === id ? { ...item, status: "read" } : item) ?? null);
    } catch {
      setNotificationError("Action impossible.");
    } finally {
      setNotificationBusyId(null);
    }
  }

  function notificationDestination(value: string | null) {
    if (!value) return `/${slug}/notifications`;
    if (value.startsWith("/") && !value.startsWith("//")) return value;
    try {
      const url = new URL(value);
      return url.protocol === "https:" ? url.toString() : `/${slug}/notifications`;
    } catch {
      return `/${slug}/notifications`;
    }
  }

  async function handleLogout() {
    if (demoMode) {
      onNavigate?.("/demo");
      return;
    }
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError("");
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) throw new Error("logout_failed");
      router.replace("/login");
      router.refresh();
    } catch {
      setLogoutError("Déconnexion impossible. Réessayez.");
      setLoggingOut(false);
    }
  }

  const renderNavItem = (item: SchoolNavigationItem) => {
    const active = !item.disabled && (pendingHref ? pendingHref === item.href : isSchoolNavigationItemActive(pathname, item.href));
    const className = item.disabled
      ? `${styles.navItem} ${styles.navItemDisabled}`
      : active
      ? `${styles.navItem} ${styles.navItemActive}`
      : styles.navItem;
    return item.disabled ? (
      <div key={item.href} className={className} aria-disabled="true" title="Bientôt disponible">
        <span className={styles.navIcon}><NavigationIcon name={itemIcon(item.href)} /></span>
        <span>{item.label}</span>
        <span className={styles.navComingSoon}>Bientôt</span>
      </div>
    ) : (
      <Link
        key={item.href}
        href={item.href}
        prefetch={!demoMode}
        className={className}
        aria-current={active ? "page" : undefined}
        onClick={navClick(item.href, () => { setPendingHref(item.href); setMobileNavOpen(false); })}
      >
        <span className={styles.navIcon}><NavigationIcon name={itemIcon(item.href)} /></span>
        <span>{item.label}</span>
        {active && <span className={styles.activeMarker} aria-hidden="true" />}
      </Link>
    );
  };
  return (
    <div className={styles.shell}>
      {mobileNavOpen && (
        <button
          type="button"
          className={styles.mobileBackdrop}
          aria-label="Fermer le menu de navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <aside className={`${styles.sidebar} ${mobileNavOpen ? styles.sidebarOpen : ""}`}>
        <Link
          href={navigation[0].href}
          className={styles.brand}
          aria-label="Accueil UNIVIA"
          onClick={navClick(navigation[0].href, () => setMobileNavOpen(false))}
        >
          <UniviaLogo variant="icon" size={36} />
          <span className={styles.brandCopy}>
            <strong>UNIVIA</strong>
          </span>
        </Link>

        <div className={styles.schoolBlock}>
          <strong>{schoolName}</strong>
        </div>

        <nav className={styles.navigation} aria-label="Navigation de l'établissement">
          <div className={styles.navSection}>
            {primaryNav.map(renderNavItem)}
          </div>
          {secondaryNav.length > 0 ? (
            <div className={styles.navSection}>
              <button
                type="button"
                className={styles.navItem}
                aria-expanded={moreOpen}
                aria-label="Plus d'entrées de navigation"
                onClick={() => setMoreOpen((open) => !open)}
              >
                <span className={styles.navIcon}><NavigationIcon name="menu" /></span>
                <span>Plus</span>
                <span className={styles.navComingSoon}>{secondaryNav.length}</span>
              </button>
              {moreOpen ? secondaryNav.map(renderNavItem) : null}
            </div>
          ) : null}
        </nav>

        <div className={styles.sidebarFooter}>
          <strong>{ROLE_LABEL[role]}</strong>
          <span>{email ?? "Compte connecté"}</span>
        </div>
      </aside>

      <div className={styles.main}>
        <header className={`${styles.topbar} ${accountMenuOpen || notificationsOpen ? styles.topbarOverlayOpen : ""}`}>
          <div className={styles.topbarLeft}>
            <button
              type="button"
              className={styles.mobileMenuButton}
              aria-label={mobileNavOpen ? "Fermer le menu" : "Ouvrir le menu"}
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((open) => !open)}
            >
              <NavigationIcon name="menu" />
            </button>
            <div className={styles.breadcrumb}>
              <strong aria-current="page">{currentLabel}</strong>
            </div>
          </div>
          <div className={styles.topbarRight}>
            <Button
              variant="ghost"
              size="sm"
              icon={
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>
                </svg>
              }
              onClick={() => { setSearchQuery(""); setSearchOpen(true); setAccountMenuOpen(false); setNotificationsOpen(false); }}
              aria-label="Rechercher une page"
              title="Rechercher une page (Ctrl+K)"
            >
              <span>Rechercher</span>
              <kbd>Ctrl K</kbd>
            </Button>

            <div className={styles.popoverAnchor}>
              <Button
                variant="ghost"
                size="sm"
                icon={
                  <>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
                    </svg>
                    {unreadPreviewCount > 0 && <span className={styles.notificationDot} aria-hidden="true" />}
                  </>
                }
                aria-label={unreadPreviewCount ? `Notifications, ${unreadPreviewCount} non lues parmi les plus récentes` : "Ouvrir les notifications"}
                aria-expanded={notificationsOpen}
                aria-haspopup="dialog"
                onClick={toggleNotifications}
              >
                <span className={styles.srOnly}>Notifications</span>
              </Button>
              {notificationsOpen && (
                <section className={styles.notificationPopover} role="dialog" aria-label="Notifications récentes">
                  <header className={styles.popoverHeader}>
                    <div>
                      <strong>Notifications</strong>
                      <span>{unreadPreviewCount} non lue{unreadPreviewCount > 1 ? "s" : ""}</span>
                    </div>
                    <button type="button" className={styles.popoverClose} onClick={() => setNotificationsOpen(false)} aria-label="Fermer les notifications">×</button>
                  </header>
                  {notificationLoading ? <p className={styles.popoverMessage}>Chargement…</p> : null}
                  {notificationError ? <p className={styles.popoverError} role="alert">{notificationError}</p> : null}
                  {!notificationLoading && !notificationError && notificationRows?.length === 0 ? (
                    <p className={styles.popoverMessage}>Rien pour le moment.</p>
                  ) : null}
                  <div className={styles.notificationPreviewList}>
                    {notificationRows?.slice(0, 5).map((notification) => (
                      <article className={notification.status === "read" || notification.status === "archived" ? styles.notificationPreviewItem : `${styles.notificationPreviewItem} ${styles.notificationPreviewUnread}`} key={notification.id}>
                        <Link
                          className={styles.notificationPreviewLink}
                          href={notificationDestination(notification.action_url)}
                          onClick={navClick(notificationDestination(notification.action_url), () => setNotificationsOpen(false))}
                        >
                          <strong>{notification.title}</strong>
                          <span>{notification.body}</span>
                          <time dateTime={notification.created_at}>{new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Conakry" }).format(new Date(notification.created_at))}</time>
                        </Link>
                        {notification.status !== "read" && notification.status !== "archived" ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void markPreviewNotificationRead(notification.id)}
                            disabled={notificationBusyId !== null}
                          >
                            {notificationBusyId === notification.id ? "…" : "Marquer lue"}
                          </Button>
                        ) : null}
                      </article>
                    ))}
                  </div>
                  <footer className={styles.popoverFooter}>
                    <Link href={`/${slug}/notifications`} prefetch={!demoMode} onClick={navClick(`/${slug}/notifications`, () => setNotificationsOpen(false))}>Tout voir</Link>
                  </footer>
                </section>
              )}
            </div>

            <div className={styles.popoverAnchor}>
              <Button
                variant="ghost"
                size="sm"
                className={styles.accountButton}
                icon={
                  <>
                    <span className={styles.avatar} aria-hidden="true">{ROLE_LABEL[role].slice(0, 1)}</span>
                    <span className={styles.accountIdentity}>
                      <strong>{ROLE_LABEL[role]}</strong>
                      <small>{email ?? "Compte connecté"}</small>
                    </span>
                    <svg className={styles.accountChevron} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m7 10 5 5 5-5" />
                    </svg>
                  </>
                }
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                onClick={() => { setAccountMenuOpen((open) => !open); setNotificationsOpen(false); }}
              >
                <span className={styles.srOnly}>Mon compte</span>
              </Button>
              {accountMenuOpen && (
                <section className={styles.accountPopover} role="menu" aria-label="Menu du compte">
                  <div className={styles.accountPopoverHeader}>
                    <span className={styles.avatar} aria-hidden="true">{ROLE_LABEL[role].slice(0, 1)}</span>
                    <span><strong>{ROLE_LABEL[role]}</strong><small>{email ?? "Compte connecté"}</small></span>
                  </div>
                  <div className={styles.accountPopoverLinks}>
                    <Link role="menuitem" href={`/${slug}/account`} prefetch={!demoMode} onClick={navClick(`/${slug}/account`, () => setAccountMenuOpen(false))}>Mon compte</Link>
                    {canOpenSettings && <Link role="menuitem" href={`/${slug}/settings`} prefetch={!demoMode} onClick={navClick(`/${slug}/settings`, () => setAccountMenuOpen(false))}>Paramètres</Link>}
                  </div>
                  <div className={styles.accountPopoverFooter}>
                    <Button variant="danger" size="sm" onClick={() => void handleLogout()} disabled={loggingOut} fullWidth>
                      {demoMode ? "Quitter la démo" : loggingOut ? "Déconnexion…" : "Se déconnecter"}
                    </Button>
                  </div>
                </section>
              )}
            </div>
          </div>
        </header>
        {(accountMenuOpen || notificationsOpen) && (
          <button
            type="button"
            className={styles.popoverBackdrop}
            aria-label="Fermer le menu ouvert"
            onClick={() => { setAccountMenuOpen(false); setNotificationsOpen(false); }}
          />
        )}
        {searchOpen && (
          <>
            <button
              type="button"
              className={styles.searchBackdrop}
              aria-label="Fermer la recherche"
              onClick={() => setSearchOpen(false)}
            />
            <section className={styles.searchDialog} role="dialog" aria-modal="true" aria-label="Recherche de pages">
              <div className={styles.searchDialogInput}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>
                </svg>
                <input
                  autoFocus
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Rechercher…"
                  aria-label="Rechercher dans les pages accessibles"
                />
                <kbd>ESC</kbd>
              </div>
              <div className={styles.searchResults}>
                {searchResults.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={!demoMode}
                    className={styles.searchResult}
                    onClick={navClick(item.href, () => { setPendingHref(item.href); setSearchOpen(false); })}
                  >
                    <span>{item.label}</span>
                    <span aria-hidden="true">›</span>
                  </Link>
                ))}
                {!searchResults.length ? <p className={styles.searchEmpty}>Aucun résultat.</p> : null}
              </div>
            </section>
          </>
        )}
        {logoutError && <p className={styles.logoutError} role="alert">{logoutError}</p>}
        <main className={styles.content}><div key={pathname} className={styles.view}>{children}</div></main>
      </div>
      <nav className={styles.mobileBottomBar} aria-label="Navigation quotidienne mobile">
        {primaryNav.map((item) => {
          const active = !item.disabled && isSchoolNavigationItemActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={!demoMode}
              className={active ? `${styles.mobileBottomItem} ${styles.mobileBottomActive}` : styles.mobileBottomItem}
              aria-current={active ? "page" : undefined}
              onClick={navClick(item.href, () => setPendingHref(item.href))}
            >
              <NavigationIcon name={itemIcon(item.href)} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}