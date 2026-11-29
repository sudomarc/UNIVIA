"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { roleCanAccess } from "@/lib/school-permissions";
import type { SchoolRole } from "@/lib/school-permissions";
import styles from "./SchoolShell.module.css";

type Props = {
  children: ReactNode;
  schoolName: string;
  slug: string;
  role: SchoolRole;
  email: string | null;
};

const ROLE_LABEL: Record<SchoolRole, string> = {
  dev: "Super administrateur",
  director: "Directeur",
  admin: "Administrateur",
  accountant: "Comptable",
  registrar: "Responsable scolarité",
  teacher: "Enseignant",
};

export default function SchoolShell({ children, schoolName, slug, role, email }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [hash, setHash] = useState("");

  useEffect(() => {
    const syncHash = () => setHash(window.location.hash);
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [pathname]);

  const canManageAcademics = roleCanAccess(role, "academic_write");
  const canManagePersonnel = role === "dev" || role === "director" || role === "admin";

  const navigation = [
    { href: `/${slug}/dashboard`, label: "Vue générale", visible: true },
    { href: `/${slug}/school-life#students`, label: "Élèves", visible: canManageAcademics },
    { href: `/${slug}/school-life#structure`, label: "Classes & cours", visible: canManageAcademics },
    { href: `/${slug}/school-life#attendance`, label: "Présences", visible: canManageAcademics },
    {
      href: `/${slug}/school-life`,
      label: role === "teacher" ? "Mon espace pédagogique" : "Scolarité",
      visible: role === "teacher" || canManageAcademics,
    },
    {
      href: `/${slug}/accounting`,
      label: "Comptabilité",
      visible: roleCanAccess(role, "finance_read"),
    },
    {
      href: `/${slug}/team`,
      label: "Personnel",
      visible: canManagePersonnel,
    },
    {
      href: `/${slug}/reports`,
      label: "Rapports",
      visible: role !== "teacher",
    },
    {
      href: `/${slug}/settings`,
      label: "Paramètres",
      visible: canManagePersonnel,
    },
  ].filter((item) => item.visible);

  const current = navigation.find((item) => {
    const [path, anchor] = item.href.split("#");
    return pathname === path && (anchor ? hash === `#${anchor}` : hash === "");
  }) ?? navigation.find((item) => item.href === `/${slug}/dashboard`) ?? navigation[0];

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
      setLogoutError("La déconnexion a échoué. Vérifiez votre connexion puis réessayez.");
      setLoggingOut(false);
    }
  }

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <Link href={`/${slug}/dashboard`} className={styles.brand} aria-label="Accueil UNIVIA">
          <span className={styles.brandMark} aria-hidden="true">U</span>
          <span className={styles.brandCopy}>
            <strong>UNIVIA</strong>
            <small>GESTION SCOLAIRE</small>
          </span>
        </Link>

        <div className={styles.schoolBlock}>
          <span className={styles.schoolEyebrow}>ÉTABLISSEMENT ACTIF</span>
          <strong>{schoolName}</strong>
          <span>/{slug}</span>
        </div>

        <nav className={styles.navigation} aria-label="Navigation de l’établissement">
          <span className={styles.navHeading}>Espace de travail</span>
          {navigation.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={item.href === current.href ? styles.navItem + " " + styles.navItemActive : styles.navItem}
              aria-current={item.href === current.href ? "page" : undefined}
            >
              <span className={styles.navIndicator} aria-hidden="true" />
              {item.label}
            </Link>
          ))}
        </nav>

        <div className={styles.sidebarFooter}>
          <span className={styles.roleLabel}>SESSION ACTIVE</span>
          <strong>{ROLE_LABEL[role]}</strong>
          <span>{email ?? "Compte connecté"}</span>
        </div>
      </aside>

      <div className={styles.main}>
        <header className={styles.topbar}>
          <div className={styles.breadcrumb}>
            <span>UNIVIA</span>
            <span aria-hidden="true">/</span>
            <strong>{schoolName}</strong>
            <span aria-hidden="true">/</span>
            <strong>{current.label}</strong>
          </div>
          <div className={styles.topbarRight}>
            <div className={styles.sessionIdentity}>
              <span className={styles.avatar} aria-hidden="true">{ROLE_LABEL[role].slice(0, 1)}</span>
              <span>
                <strong>{ROLE_LABEL[role]}</strong>
                <small>{email ?? "Compte connecté"}</small>
              </span>
            </div>
            <button type="button" className={styles.logoutButton} onClick={() => void handleLogout()} disabled={loggingOut}>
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
