import Link from "next/link";
import styles from "./Footer.module.css";

const currentYear = new Date().getFullYear();

export default function Footer() {
  return (
    <footer className={styles.footer} role="contentinfo">
      <div className={styles.container}>
        <div className={styles.grid}>
          <div className={styles.brand}>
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
            <p className={styles.tagline}>
              Système intelligent de gestion des présences scolaires par QR code.
            </p>
            <p className={styles.location}>
              Conakry, Guinée
            </p>
          </div>

          <nav className={styles.navSection} aria-labelledby="footer-nav-title">
            <h3 id="footer-nav-title" className={styles.navTitle}>
              Navigation
            </h3>
            <ul className={styles.navList}>
              <li><Link href="#accueil" className={styles.navLink}>Accueil</Link></li>
              <li><Link href="#fonctionnalites" className={styles.navLink}>Fonctionnalités</Link></li>
              <li><Link href="#comment-ca-marche" className={styles.navLink}>Comment ça marche</Link></li>
              <li><Link href="#applications" className={styles.navLink}>Applications</Link></li>
              <li><Link href="#videos" className={styles.navLink}>Démonstration</Link></li>
              <li><Link href="#faq" className={styles.navLink}>FAQ</Link></li>
            </ul>
          </nav>

          <nav className={styles.navSection} aria-labelledby="footer-access-title">
            <h3 id="footer-access-title" className={styles.navTitle}>
              Accès
            </h3>
            <ul className={styles.navList}>
              <li><Link href="/login" className={styles.navLink}>Espace direction</Link></li>
              <li><Link href="/login" className={styles.navLink}>Scanner PWA</Link></li>
              <li><Link href="/login" className={styles.navLink}>Application mobile</Link></li>
            </ul>
          </nav>

          <div className={styles.contact}>
            <h3 className={styles.navTitle}>
              Contact
            </h3>
            <address className={styles.address}>
              <p className={styles.contactItem}>
                <span className={styles.contactLabel}>Guinée</span>
              </p>
              <p className={styles.contactItem}>
                <span className={styles.contactLabel}>Conakry</span>
              </p>
            </address>
          </div>
        </div>

        <div className={styles.bottom}>
          <p className={styles.copyright}>
            &copy; {currentYear} UNIVIA. Tous droits réservés.
          </p>
          <p className={styles.legal}>
            Système de gestion des présences scolaires par QR code — Conakry, Guinée
          </p>
        </div>
      </div>
    </footer>
  );
}