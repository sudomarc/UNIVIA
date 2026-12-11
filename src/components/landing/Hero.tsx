import Link from "next/link";
import styles from "./Hero.module.css";
import { DEMO_REQUEST_HREF } from "./demoContact";

export default function Hero() {
  return (
    <section id="accueil" className={styles.hero} aria-labelledby="hero-title">
      <div className={styles.background} aria-hidden="true">
        <div className={styles.blob1} />
        <div className={styles.blob2} />
      </div>

      <div className={styles.container}>
        <div className={styles.content}>
          <p className={styles.eyebrow}>Outil de suivi des présences pour les établissements d’enseignement</p>
          <h1 id="hero-title" className={styles.title}>
            Le suivi des présences, dans un cadre pensé pour votre établissement.
          </h1>
          <p className={styles.subtitle}>
            UNIVIA réunit le pointage QR, le suivi des présences et des outils de gestion
            autour du dossier de l’établissement. Le périmètre du pilote est
            volontairement limité aux opérations essentielles.
          </p>
          <div className={styles.actions}>
            <Link href={DEMO_REQUEST_HREF} className={`${styles.btn} ${styles.btnPrimary}`}>
              Demander une démo
            </Link>
            <Link href="#fonctionnalites" className={`${styles.btn} ${styles.btnSecondary}`}>
              Découvrir UNIVIA
            </Link>
          </div>
        </div>

        <div className={styles.visual} aria-hidden="true">
          <div style={{ position: "absolute", zIndex: 2, top: 8, left: 8, padding: "4px 8px", borderRadius: 6, background: "rgba(255,255,255,.92)", color: "#45556b", fontSize: 10, fontWeight: 700, letterSpacing: ".04em" }}>APERÇU ILLUSTRATIF · DONNÉES FICTIVES</div>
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
                    <span className={styles.statValue}>—</span>
                  </div>
                  <div className={styles.statCard}>
                    <span className={styles.statLabel}>Présents</span>
                    <span className={styles.statValue}>—</span>
                  </div>
                  <div className={styles.statCard}>
                    <span className={styles.statLabel}>Scans</span>
                    <span className={styles.statValue}>—</span>
                  </div>
                  <div className={styles.statCard}>
                    <span className={styles.statLabel}>Cours</span>
                    <span className={styles.statValue}>—</span>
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
                    <span>Groupe A</span>
                    <span>Cours 1</span>
                    <span>Salle —</span>
                    <span>Horaire —</span>
                    <span className={styles.present}>—</span>
                    <span className={styles.absent}>—</span>
                  </div>
                  <div className={styles.tableRow}>
                    <span>Groupe B</span>
                    <span>Cours 2</span>
                    <span>Salle —</span>
                    <span>Horaire —</span>
                    <span className={styles.present}>—</span>
                    <span className={styles.absent}>—</span>
                  </div>
                  <div className={styles.tableRow}>
                    <span>Groupe C</span>
                    <span>Cours 3</span>
                    <span>Salle —</span>
                    <span>Horaire —</span>
                    <span className={styles.present}>—</span>
                    <span className={styles.absent}>3</span>
                  </div>
                  <div className={styles.tableRow}>
                    <span>Groupe D</span>
                    <span>Cours 4</span>
                    <span>Salle —</span>
                    <span>Horaire —</span>
                    <span className={styles.present}>—</span>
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
                    <div className={styles.resultName}>Étudiant fictif</div>
                    <div className={styles.resultClass}>Groupe A • Cours 1</div>
                  </div>
                  <div className={`${styles.resultStatus} ${styles.success}`}>Exemple d’état</div>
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