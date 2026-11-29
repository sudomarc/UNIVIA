"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import styles from "./PlatformShell.module.css";

type Props = {
  children: ReactNode;
  fullName: string;
  email: string;
};

const navigation = [
  { href: "/platform/schools", label: "Vue d’ensemble" },
  { href: "/platform/establishments", label: "Établissements" },
  { href: "/platform/accounts", label: "Comptes utilisateurs" },
  { href: "/platform/activity", label: "Activité et sécurité" },
  { href: "/platform/settings", label: "Paramètres de plateforme" },
];

export default function PlatformShell({ children, fullName, email }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  const current = navigation.find((item) =>
    pathname === item.href || (item.href !== "/platform/schools" && pathname.startsWith(item.href + "/"))
  ) ?? navigation[0];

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
      router.replace("/login");
      router.refresh();
    } catch {
      setLogoutError("Déconnexion impossible. Vérifiez votre connexion puis réessayez.");
      setLoggingOut(false);
    }
  }

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <div className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">U</span>
          <span>
            <span className={styles.brandName}>UNIVIA</span>
            <span className={styles.brandCaption}>PLATFORM CONSOLE</span>
          </span>
        </div>
        <nav className={styles.nav} aria-label="Navigation Super Admin">
          <span className={styles.navLabel}>Administration centrale</span>
          {navigation.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={item.href === current.href ? styles.navItem + " " + styles.navItemActive : styles.navItem}
              aria-current={item.href === current.href ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className={styles.sidebarFooter}>
          <div className={styles.accountLabel}>Compte connecté</div>
          <div className={styles.accountName}>{fullName || "Super Administrateur"}</div>
          <div className={styles.accountEmail}>{email}</div>
          <span className={styles.roleTag}>SUPER ADMINISTRATEUR</span>
        </div>
      </aside>
      <div className={styles.main}>
        <header className={styles.topbar}>
          <div className={styles.breadcrumb}>
            UNIVIA <span aria-hidden="true">/</span>
            <span className={styles.currentPage}>{current.label}</span>
          </div>
          <div className={styles.topActions}>
            <div className={styles.topProfile} aria-label="Compte connecté : Super Administrateur">
              <span className={styles.profileAvatar} aria-hidden="true">SA</span>
              <span className={styles.profileIdentity}>
                <strong>{fullName || "Super Administrateur"}</strong>
                <small>{email}</small>
              </span>
            </div>
            <button
              type="button"
              className={styles.logoutButton}
              onClick={() => void handleLogout()}
              disabled={loggingOut}
            >
              {loggingOut ? "Déconnexion…" : "Se déconnecter"}
            </button>
          </div>
        </header>
        {logoutError ? <p className={styles.logoutError} role="alert">{logoutError}</p> : null}
        <main className={styles.content}>{children}</main>
      </div>
    </div>
  );
}
