"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import styles from "./Header.module.css";

const navLinks = [
  { href: "#accueil", label: "Accueil" },
  { href: "#fonctionnalites", label: "Fonctionnalités" },
  { href: "#comment-ca-marche", label: "Comment ça marche" },
  { href: "#applications", label: "Applications" },
  { href: "#videos", label: "Démonstration" },
  { href: "#faq", label: "FAQ" },
];

export default function Header() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const toggleMenu = () => setIsMenuOpen((prev) => !prev);
  const closeMenu = () => setIsMenuOpen(false);

  return (
    <header
      className={`${styles.header} ${isScrolled ? styles.scrolled : ""} ${isMenuOpen ? styles.menuOpen : ""}`}
      role="banner"
    >
      <div className={styles.container}>
        <Link href="/" className={styles.logo} aria-label="UNIVIA - Accueil">
          <svg
            className={styles.logoIcon}
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
          >
            <rect width="32" height="32" rx="8" fill="currentColor" />
            <path
              d="M8 16L14 22L24 10"
              stroke="white"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className={styles.logoText}>UNIVIA</span>
        </Link>

        <nav className={styles.nav} role="navigation" aria-label="Navigation principale">
          <ul className={styles.navList}>
            {navLinks.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  className={styles.navLink}
                  onClick={closeMenu}
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className={styles.actions}>
          <Link
            href="/login"
            className={`${styles.btn} ${styles.btnSecondary}`}
            onClick={closeMenu}
          >
            Connexion
          </Link>
          <Link
            href="/login"
            className={`${styles.btn} ${styles.btnPrimary}`}
            onClick={closeMenu}
          >
            Accéder à mon espace
          </Link>
        </div>

        <button
          className={styles.menuButton}
          onClick={toggleMenu}
          aria-expanded={isMenuOpen}
          aria-controls="mobile-menu"
          aria-label={isMenuOpen ? "Fermer le menu" : "Ouvrir le menu"}
        >
          <span className={styles.hamburger} aria-hidden="true">
            <span className={`${styles.bar} ${isMenuOpen ? styles.barOpen1 : ""}`} />
            <span className={`${styles.bar} ${isMenuOpen ? styles.barOpen2 : ""}`} />
            <span className={`${styles.bar} ${isMenuOpen ? styles.barOpen3 : ""}`} />
          </span>
        </button>
      </div>

      <div id="mobile-menu" className={styles.mobileMenu} role="navigation" aria-label="Menu mobile">
        <ul className={styles.mobileNavList}>
          {navLinks.map((link) => (
            <li key={link.href}>
              <a href={link.href} className={styles.mobileNavLink} onClick={closeMenu}>
                {link.label}
              </a>
            </li>
          ))}
          <li className={styles.mobileActions}>
            <Link href="/login" className={`${styles.btn} ${styles.btnSecondary} ${styles.mobileBtn}`} onClick={closeMenu}>
              Connexion
            </Link>
            <Link href="/login" className={`${styles.btn} ${styles.btnPrimary} ${styles.mobileBtn}`} onClick={closeMenu}>
              Accéder à mon espace
            </Link>
          </li>
        </ul>
      </div>
    </header>
  );
}