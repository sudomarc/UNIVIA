"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { getCurrentPlatformNavigationItem, getPlatformNavigation } from "@/lib/platform-navigation";
import { clearThemeDeviceState } from "@/lib/theme";
import { Button } from "@/components/ui/Button";
import { useThemePreference } from "@/components/ui/ThemeSelector";
import styles from "./PlatformShell.module.css";
import UniviaLogo from "@/components/brand/UniviaLogo";

type Props = {
  children: ReactNode;
  fullName: string;
  email: string;
};

function PlatformIcon({ href }: { href: string }) {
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

  if (href === "/platform/schools") {
    return (
      <svg {...common}>
        <rect x="3" y="3" width="8" height="8" rx="1.5" />
        <rect x="14" y="3" width="7" height="5" rx="1.5" />
        <rect x="14" y="11" width="7" height="10" rx="1.5" />
        <rect x="3" y="14" width="8" height="7" rx="1.5" />
      </svg>
    );
  }
  if (href === "/platform/establishments") {
    return <svg {...common}><path d="M3 21V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v15M2 21h20M8 8h2m4 0h2m-8 4h2m4 0h2" /></svg>;
  }
  if (href === "/platform/plans") {
    return <svg {...common}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18m-13 5h3" /></svg>;
  }
  if (href === "/platform/accounts") {
    return <svg {...common}><circle cx="9" cy="8" r="3.5" /><path d="M2 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1m1-12h5m-2.5-2.5v5" /></svg>;
  }
  if (href === "/platform/activity") {
    return <svg {...common}><path d="M4 19V5m0 14h16M7 15l4-5 3 2 5-7" /></svg>;
  }
  return <svg {...common}><path d="M4 19V5m0 14h16M7 15l4-5 3 2 5-7" /></svg>;
}

export default function PlatformShell({ children, fullName, email }: Props) {
  // Thème du compte réappliqué dans ce shell aussi (pas seulement
  // l'espace établissement) : l'email identifie la préférence.
  useThemePreference(email);
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((open) => !open);
        setSearchQuery("");
      }
      if (event.key === "Escape") setSearchOpen(false);
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const [pending, setPending] = useState<{ href: string; from: string } | null>(null);
  const pendingHref = pending && pending.from === pathname ? pending.href : null;
  const setPendingHref = (href: string) => setPending({ href, from: pathname });
  const navigation = getPlatformNavigation();
  const current = getCurrentPlatformNavigationItem(pathname);
  const searchResults = navigation.filter((item) =>
    item.label.toLocaleLowerCase("fr").includes(searchQuery.trim().toLocaleLowerCase("fr"))
  );

  async function handleLogout() {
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
      clearThemeDeviceState();
      router.replace("/login");
      router.refresh();
    } catch {
      setLogoutError("Déconnexion impossible. Vérifiez votre connexion puis réessayez.");
      setLoggingOut(false);
    }
  }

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
        <Link href="/platform/schools" prefetch className={styles.brand} onClick={() => setMobileNavOpen(false)}>
          <UniviaLogo variant="icon" size={36} />
          <span className={styles.brandCopy}>
            <span className={styles.brandName}>UNIVIA</span>
          </span>
        </Link>

        <nav className={styles.nav} aria-label="Navigation Super Admin">
          <span className={styles.navLabel}>Plateforme</span>
          {navigation.map((item) => {
            const active = pendingHref ? pendingHref === item.href : item.href === current.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                className={active ? `${styles.navItem} ${styles.navItemActive}` : styles.navItem}
                aria-current={item.href === current.href ? "page" : undefined}
                onClick={() => { setPendingHref(item.href); setMobileNavOpen(false); }}
              >
                <span className={styles.navIcon}><PlatformIcon href={item.href} /></span>
                <span>{item.label}</span>
                {active && <span className={styles.activeMarker} aria-hidden="true" />}
              </Link>
            );
          })}
        </nav>

        <div className={styles.sidebarFooter}>
          <div className={styles.accountName}>{fullName || "Super Administrateur"}</div>
          <div className={styles.accountEmail}>{email}</div>
        </div>
      </aside>

      <div className={styles.main}>
        <header className={styles.topbar}>
          <div className={styles.topbarLeft}>
            <button
              type="button"
              className={styles.mobileMenuButton}
              aria-label={mobileNavOpen ? "Fermer le menu" : "Ouvrir le menu"}
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((open) => !open)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <path d="M4 6h16M4 12h16M4 18h16"/>
              </svg>
            </button>
            <div className={styles.breadcrumb}>
              <strong className={styles.currentPage} aria-current="page">{current.label}</strong>
            </div>
          </div>
          <div className={styles.topActions}>
            <Button
              variant="ghost"
              size="sm"
              icon={
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>
                </svg>
              }
              onClick={() => { setSearchQuery(""); setSearchOpen(true); }}
              aria-label="Rechercher une page"
              title="Rechercher une page (Ctrl+K)"
            >
              <span>Rechercher</span>
              <kbd>Ctrl K</kbd>
            </Button>
            <div className={styles.topProfile} aria-label="Compte connecté : Super Administrateur">
              <span className={styles.profileAvatar} aria-hidden="true">SA</span>
              <span className={styles.profileIdentity}>
                <strong>{fullName || "Super Administrateur"}</strong>
                <small>{email}</small>
              </span>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void handleLogout()} disabled={loggingOut}>
              {loggingOut ? "Déconnexion…" : "Se déconnecter"}
            </Button>
          </div>
        </header>
        {searchOpen && (
          <>
            <button
              type="button"
              className={styles.searchBackdrop}
              aria-label="Fermer la recherche"
              onClick={() => setSearchOpen(false)}
            />
            <section className={styles.searchDialog} role="dialog" aria-modal="true" aria-label="Recherche de pages plateforme">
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
                  aria-label="Rechercher dans les pages de la plateforme"
                />
                <kbd>ESC</kbd>
              </div>
              <div className={styles.searchResults}>
                {searchResults.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch
                    className={styles.searchResult}
                    onClick={() => { setPendingHref(item.href); setSearchOpen(false); }}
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
    </div>
  );
}