"use client";

import Link from "next/link";

import { useRouter } from "next/navigation";
import { useState, useCallback, useEffect, useRef } from "react";
import styles from "./Shell.module.css";
import UniviaLogo from "@/components/brand/UniviaLogo";
import { isDashboardViewEnabled, isDashboardViewVisible, isDeveloperView, type DashboardView } from "@/lib/dashboard-navigation";
import { clearThemeDeviceState } from "@/lib/theme";
import { useThemePreference } from "@/components/ui/ThemeSelector";

type Vue = DashboardView;

/** Navigation groupée par intention : ce que je fais, pas l'organigramme. */
const NAV_SECTIONS: {
  label: string;
  developerOnly?: boolean;
  items: { id: Vue; label: string }[];
}[] = [
  {
    label: "Aujourd'hui",
    items: [{ id: "general", label: "Vue générale" }],
  },
  {
    label: "Élèves",
    items: [
      { id: "gestion-eleves", label: "Élèves" },
      { id: "classes", label: "Classes" },
      { id: "qr", label: "Cartes QR" },
    ],
  },
  {
    label: "Enseignement",
    items: [
      { id: "cours", label: "Cours" },
      { id: "gestion-cours", label: "Programmes" },
      { id: "enseignants", label: "Enseignants" },
    ],
  },
  {
    label: "Présences",
    items: [
      { id: "presences", label: "Appel" },
      { id: "absences", label: "Absences" },
    ],
  },
  {
    label: "Finances",
    items: [
      { id: "scolarite", label: "Scolarité" },
      { id: "comptabilite", label: "Comptabilité" },
    ],
  },
  {
    label: "Développeur",
    developerOnly: true,
    items: [
      { id: "developpeur", label: "Espace DEV" },
      { id: "utilisateurs", label: "Comptes" },
      { id: "jeux-test", label: "Données de test" },
      { id: "journal", label: "Journal" },
      { id: "parametres", label: "Paramètres" },
    ],
  },
];

function Icon({ id }: { id: Vue }) {
  const svg: Record<Vue, JSX.Element> = {
    general: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
        <line x1="3" y1="9" x2="21" y2="9" />
        <line x1="9" y1="21" x2="9" y2="9" />
      </svg>
    ),
    absences: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
        <line x1="16" y1="2" x2="16" y2="6" />
        <line x1="8" y1="2" x2="8" y2="6" />
        <line x1="3" y1="10" x2="21" y2="10" />
      </svg>
    ),
    classes: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 21V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14" />
        <path d="M2 21h20M9 9h1m4 0h1M9 13h1m4 0h1M10 21v-4h4v4" />
      </svg>
    ),
    cours: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 4.5A2.5 2.5 0 0 1 5.5 2H21v17H5.5A2.5 2.5 0 0 0 3 21.5z" />
        <path d="M3 4.5v17M7 6h10M7 10h8" />
      </svg>
    ),
    qr: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="8" height="16" rx="1" ry="1" />
        <rect x="13" y="4" width="8" height="16" rx="1" ry="1" />
        <path d="M7 8h4v4H7zM17 8h2m-2 4h2M7 16h10" />
      </svg>
    ),
    "gestion-eleves": (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="9" cy="7" r="4" />
        <path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M18 8h4m-2-2v4" />
      </svg>
    ),
    "gestion-cours": (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="17" rx="2" />
        <path d="M16 2v4M8 2v4M3 10h18M8 14h8m-8 3h5" />
      </svg>
    ),
    enseignants: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="9" cy="7" r="4" />
        <path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2m1-14h5m-2.5-2.5v5" />
      </svg>
    ),
    presences: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 4h16v16H4zM8 9l2 2 5-5M8 16h8" />
      </svg>
    ),
    utilisateurs: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="9" cy="7" r="4" />
        <path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M19 8v6m-3-3h6" />
      </svg>
    ),
    journal: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 4h16v16H4zM8 8h8M8 12h8M8 16h5" />
      </svg>
    ),
    developpeur: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="m8 10-2 2 2 2m4 0h4M8 7h8" />
      </svg>
    ),
    "jeux-test": (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3" />
        <path d="M8 15h8" />
      </svg>
    ),
    parametres: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 21v-7m0-4V3m8 18v-9m0-4V3m8 18v-5m0-4V3M1 14h6m2-6h6m2 8h6" />
      </svg>
    ),
    securite: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4M12 15v2" />
      </svg>
    ),
    scolarite: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <line x1="12" y1="1" x2="12" y2="23" />
        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
      </svg>
    ),
    comptabilite: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="2" y="6" width="20" height="12" rx="2" ry="2" />
        <path d="M2 10h20M7 14h3m4 0h3" />
      </svg>
    ),
  };

  return <span className={styles.icon}>{svg[id]}</span>;
}

interface ShellProps {
  vue: Vue;
  role: "admin" | "dev";
  /** Email du compte connecté, pour réappliquer son thème. */
  email?: string | null;
  onViewChange: (id: Vue) => void;
  children: React.ReactNode;
}

export default function Shell({ vue, role, email, onViewChange, children }: ShellProps) {
  useThemePreference(email);
  const router = useRouter();
  // The desktop sidebar is always visible; this state only controls the
  // off-canvas navigation on narrow viewports.
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pending, setPending] = useState<{ vue: Vue; from: Vue } | null>(null);
  const pendingVue = pending && pending.from === vue ? pending.vue : null;
  const activeVue = pendingVue ?? vue;
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const toggleSidebar = useCallback(() => setSidebarOpen((open) => !open), []);
  const currentView = NAV_SECTIONS.flatMap((section) => section.items)
    .find((item) => item.id === vue)?.label ?? "Mon compte";

  useEffect(() => {
    if (!accountMenuOpen) return;
    accountMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
  }, [accountMenuOpen]);

  const fermerMenuCompte = useCallback((restoreFocus = true) => {
    setAccountMenuOpen(false);
    if (restoreFocus) accountTriggerRef.current?.focus();
  }, []);

  const gererClavierMenuCompte = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
    );
    if (items.length === 0) return;

    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    let nextIndex: number | null = null;

    switch (event.key) {
      case "ArrowDown":
        nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
        break;
      case "ArrowUp":
        nextIndex = currentIndex < 0 ? items.length - 1 : (currentIndex - 1 + items.length) % items.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = items.length - 1;
        break;
      case "Escape":
        event.preventDefault();
        fermerMenuCompte();
        return;
      case "Tab":
        // Return focus to the trigger before the browser performs normal tab order.
        // The transparent outside-click button is removed and never enters that order.
        fermerMenuCompte();
        return;
      default:
        return;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      items[nextIndex]?.focus();
    }
  }, [fermerMenuCompte]);

  const [logoutError, setLogoutError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const deconnexion = useCallback(async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError("");
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
      // Session encore valide si le serveur refuse : on reste, on
      // le dit, on ne simule pas une déconnexion.
      if (!response.ok) throw new Error("logout_failed");
      clearThemeDeviceState();
      router.replace("/login");
      router.refresh();
    } catch {
      setLogoutError("Déconnexion impossible. Vérifiez votre connexion puis réessayez.");
      setLoggingOut(false);
    }
  }, [loggingOut, router]);

  const choisirVue = useCallback((id: Vue) => {
    if (!isDashboardViewEnabled(id) || (isDeveloperView(id) && role !== "dev")) return;
    setPending({ vue: id, from: vue });
    onViewChange(id);
    setSidebarOpen(false);
    setAccountMenuOpen(false);
  }, [onViewChange, role, vue]);

  return (
    <div className={styles.shell}>
      <nav
        id="verifycheck-sidebar"
        className={`${styles.sidebar} ${sidebarOpen ? styles.open : ""}`}
        aria-label="Navigation principale"
      >
        <div className={styles.sidebarHead}>
          <UniviaLogo variant="icon" size={36} />
          <div className={styles.logoText}>UNIVIA</div>
        </div>

        <div className={styles.nav}>
          {NAV_SECTIONS.map((section) => {
            if (section.developerOnly && role !== "dev") return null;
            // Mode pilote : les modules gelés sont masqués de la navigation
            // (code conservé, voir docs/PILOT_SCOPE.md). Une section devenue
            // vide n'est pas affichée.
            const visibleItems = section.items.filter((v) => isDashboardViewVisible(v.id));
            if (visibleItems.length === 0) return null;
            return (
              <section key={section.label} className={styles.navSection} aria-label={section.label}>
                <div className={styles.navHeading}>{section.label}</div>
                {visibleItems.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    className={`${styles.navItem} ${activeVue === v.id ? styles.active : ""} ${pendingVue === v.id ? styles.pending : ""} ${!isDashboardViewEnabled(v.id) ? styles.disabled : ""}`}
                    onClick={() => choisirVue(v.id)}
                    disabled={!isDashboardViewEnabled(v.id)}
                    title={!isDashboardViewEnabled(v.id) ? "Section indisponible" : undefined}
                    aria-current={activeVue === v.id ? "page" : undefined}
                  >
                    <Icon id={v.id} />
                    <span>{v.label}</span>
                  </button>
                ))}
              </section>
            );
          })}
          {role === "dev" ? (
            <section className={styles.navSection} aria-label="Plateforme">
              <div className={styles.navHeading}>Plateforme</div>
              <Link className={styles.navItem} href="/platform/schools" prefetch>
                <span className={styles.icon} aria-hidden="true">▦</span>
                <span>Établissements</span>
              </Link>
            </section>
          ) : null}
        </div>

      </nav>

      <div className={styles.body}>
        {sidebarOpen ? (
          <button
            type="button"
            className={styles.backdrop}
            onClick={() => setSidebarOpen(false)}
            aria-label="Fermer le menu"
          />
        ) : null}

        <header className={styles.topbar}>
          <div className={styles.topbarInner}>
            <button
              type="button"
              className={styles.burger}
              aria-label={sidebarOpen ? "Fermer le menu" : "Ouvrir le menu"}
              aria-controls="verifycheck-sidebar"
              aria-expanded={sidebarOpen}
              onClick={toggleSidebar}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {sidebarOpen ? (
                  <path d="M18 6 6 18M6 6l12 12" />
                ) : (
                  <>
                    <line x1="3" y1="6" x2="21" y2="6" />
                    <line x1="3" y1="12" x2="21" y2="12" />
                    <line x1="3" y1="18" x2="21" y2="18" />
                  </>
                )}
              </svg>
            </button>

            <div className={styles.topbarLeft}>
              <span className={styles.topbarSection}>{currentView}</span>
            </div>

            <div className={styles.topbarRight}>
              <div className={styles.accountMenu}>
                <button
                  ref={accountTriggerRef}
                  type="button"
                  className={styles.account}
                  aria-label={role === "dev" ? "Compte DEV" : "Compte ADMIN"}
                  aria-haspopup="menu"
                  aria-expanded={accountMenuOpen}
                  aria-controls="verifycheck-account-menu"
                  onClick={() => setAccountMenuOpen((open) => !open)}
                >
                  <span className={styles.avatar}>{role === "dev" ? "DV" : "AD"}</span>
                  <span className={styles.accountLabel}>{role === "dev" ? "Développeur" : "Administration"}</span>
                  <span className={styles.roleBadge}>{role === "dev" ? "DEV" : "ADMIN"}</span>
                  <span className={styles.accountChevron} aria-hidden="true">{accountMenuOpen ? "⌃" : "⌄"}</span>
                </button>
                {accountMenuOpen && (
                  <>
                    <button
                      type="button"
                      tabIndex={-1}
                      className={styles.menuDismiss}
                      aria-label="Fermer le menu du compte"
                      onClick={() => fermerMenuCompte()}
                    />
                    <div
                      ref={accountMenuRef}
                      id="verifycheck-account-menu"
                      className={styles.accountDropdown}
                      role="menu"
                      aria-label="Menu du compte"
                      onKeyDown={gererClavierMenuCompte}
                    >
                      <div className={styles.accountMenuHeading}>
                        <strong>{role === "dev" ? "Développeur" : "Administration"}</strong>
                      </div>
                      <button
                        type="button"
                        role="menuitem"
                        className={styles.accountMenuItem}
                        onClick={() => {
                          choisirVue("securite");
                          accountTriggerRef.current?.focus();
                        }}
                      >
                        <span className={styles.menuItemIcon} aria-hidden="true">♙</span>
                        <span>Mot de passe</span>
                      </button>
                      <div className={styles.accountMenuDivider} />
                      <button
                        type="button"
                        role="menuitem"
                        className={styles.accountMenuItem}
                        disabled={loggingOut}
                        onClick={() => { fermerMenuCompte(false); void deconnexion(); }}
                      >
                        <span className={styles.menuItemIcon} aria-hidden="true">↪</span>
                        <span>{loggingOut ? "Déconnexion…" : "Se déconnecter"}</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </header>

        <main className={styles.main}>
          {logoutError ? <p className={styles.logoutError} role="alert">{logoutError}</p> : null}
          <div key={vue} className={styles.view}>{children}</div>
        </main>
      </div>
    </div>
  );
}
