import Link from "next/link";
import styles from "./Hero.module.css";

export default function Hero() {
  return (
    <section id="accueil" className={styles.hero} aria-labelledby="hero-title">
      <div className={styles.background} aria-hidden="true">
        <div className={styles.blob1} />
        <div className={styles.blob2} />
      </div>

      <div className={styles.container}>
        <div className={styles.content}>
          <p className={styles.eyebrow}>Système de gestion des présences scolaires</p>
          <h1 id="hero-title" className={styles.title}>
            Le suivi des présences scolaires, simplement et intelligemment.
          </h1>
          <p className={styles.subtitle}>
            UNIVIA modernise le pointage scolaire grâce aux cartes QR code, au
            suivi en temps réel des présences et à un tableau de bord centralisé
            pour les établissements.
          </p>
          <div className={styles.actions}>
            <Link href="#fonctionnalites" className={`${styles.btn} ${styles.btnPrimary}`}>
              Découvrir UNIVIA
            </Link>
            <Link href="/login" className={`${styles.btn} ${styles.btnSecondary}`}>
              Accéder à mon espace
            </Link>
          </div>
        </div>

        <div className={styles.visual} aria-hidden="true">
          <div className={styles.deviceFrame}>
            <div className={styles.deviceHeader}>
              <div className={styles.dots}>
                <span />
                <span />
                <span />
              </div>
            </div>
            <div className={styles.deviceScreen}>
              <div className={styles.dashboardPreview}>
                <div className={styles.previewHeader}>
                  <div className={styles.previewTitle}>Dashboard Direction</div>
                  <div className={styles.previewActions}>
                    <span className={styles.previewBtn} />
                    <span className={styles.previewBtn} />
                    <span className={styles.previewBtnPrimary} />
                  </div>
                </div>
                <div className={styles.previewStats}>
                  <div className={styles.statCard}>
                    <span className={styles.statLabel}>Effectif</span>
                    <span className={styles.statValue}>1 247</span>
                  </div>
                  <div className={styles.statCard}>
                    <span className={styles.statLabel}>Présents</span>
                    <span className={styles.statValue}>1 156</span>
                  </div>
                  <div className={styles.statCard}>
                    <span className={styles.statLabel}>Scans</span>
                    <span className={styles.statValue}>98</span>
                  </div>
                  <div className={styles.statCard}>
                    <span className={styles.statLabel}>Cours</span>
                    <span className={styles.statValue}>24</span>
                  </div>
                </div>
                <div className={styles.previewTable}>
                  <div className={styles.tableHeader}>
                    <span>Classe</span>
                    <span>Cours</span>
                    <span>Salle</span>
                    <span>Horaire</span>
                    <span>Présents</span>
                    <span>Absents</span>
                  </div>
                  <div className={styles.tableRow}>
                    <span>6ème A</span>
                    <span>Mathématiques</span>
                    <span>Salle 101</span>
                    <span>08:00-09:00</span>
                    <span className={styles.present}>42/45</span>
                    <span className={styles.absent}>3</span>
                  </div>
                  <div className={styles.tableRow}>
                    <span>Terminale S</span>
                    <span>Physique</span>
                    <span>Labo 2</span>
                    <span>09:00-10:00</span>
                    <span className={styles.present}>28/30</span>
                    <span className={styles.absent}>2</span>
                  </div>
                  <div className={styles.tableRow}>
                    <span>4ème B</span>
                    <span>Français</span>
                    <span>Salle 204</span>
                    <span>10:00-11:00</span>
                    <span className={styles.present}>35/38</span>
                    <span className={styles.absent}>3</span>
                  </div>
                  <div className={styles.tableRow}>
                    <span>5ème C</span>
                    <span>Histoire-Géo</span>
                    <span>Salle 108</span>
                    <span>11:00-12:00</span>
                    <span className={styles.present}>40/42</span>
                    <span className={styles.absent}>2</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className={styles.mobileFrame}>
            <div className={styles.mobileHeader}>
              <div className={styles.mobileTitle}>Scanner QR</div>
            </div>
            <div className={styles.mobileScreen}>
              <div className={styles.scannerPreview}>
                <div className={styles.cameraFrame}>
                  <div className={styles.cameraOverlay}>
                    <svg viewBox="0 0 120 120" className={styles.qrGuide} aria-hidden="true">
                      <path
                        d="M20 20h30M20 20v30M70 20h-30M70 20v30M20 100h30M20 100v-30M70 100h-30M70 100v-30"
                        stroke="currentColor"
                        strokeWidth="3"
                        strokeLinecap="round"
                        fill="none"
                      />
                    </svg>
                  </div>
                </div>
                <div className={styles.scannerResult}>
                  <div className={styles.resultAvatar} />
                  <div className={styles.resultInfo}>
                    <div className={styles.resultName}>Mamadou Diallo</div>
                    <div className={styles.resultClass}>6ème A • Mathématiques</div>
                  </div>
                  <div className={`${styles.resultStatus} ${styles.success}`}>Présence confirmée</div>
                </div>
                <div className={styles.scannerNav}>
                  <button className={styles.navItem} aria-label="Accueil" />
                  <button className={`${styles.navItem} ${styles.active}`} aria-label="Scanner" />
                  <button className={styles.navItem} aria-label="Historique" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className={styles.scrollIndicator} aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 5v14M19 12l-7 7-7-7" />
        </svg>
      </div>
    </section>
  );
}