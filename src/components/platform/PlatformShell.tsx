
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import styles from "./PlatformShell.module.css";

type Props = {
  children: ReactNode;
  fullName: string;
  email: string;
};

const navigation = [
  { href: "/platform/schools", label: "Vue d’ensemble" },
  { href: "/platform/establishments", label: "Établissements" },
  { href: "/platform/accounts", label: "Comptes des établissements" },
  { href: "/platform/activity", label: "Activité et sécurité" },
  { href: "/platform/settings", label: "Paramètres" },
];

export default function PlatformShell({ children, fullName, email }: Props) {
  const pathname = usePathname();
  const current = navigation.find((item) =>
    pathname === item.href || (item.href !== "/platform/schools" && pathname.startsWith(item.href + "/"))
  ) ?? navigation[0];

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
                <strong>Super Administrateur</strong>
                <small>{email}</small>
              </span>
            </div>
            <div className={styles.topMeta}>
              <span className={styles.statusDot} aria-hidden="true" />
              Plateforme sécurisée
            </div>
          </div>
        </header>
        <main className={styles.content}>{children}</main>
      </div>
    </div>
  );
}
