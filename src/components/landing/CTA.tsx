import Link from "next/link";
import styles from "./CTA.module.css";

export default function CTA() {
  return (
    <section id="contact" className={styles.section} aria-labelledby="cta-title">
      <div className={styles.container}>
        <div className={styles.content}>
          <div className={styles.textContent}>
            <p className={styles.eyebrow}>Prêt à commencer ?</p>
            <h2 id="cta-title" className={styles.title}>
              Rejoignez les établissements qui modernisent leur suivi des présences
            </h2>
            <p className={styles.subtitle}>
              UNIVIA est déployé et opérationnel. Accédez à votre espace direction
              ou demandez une démonstration adaptée à votre établissement.
            </p>
          </div>
          <div className={styles.actions}>
            <Link href="/login" className={`${styles.btn} ${styles.btnPrimary}`}>
              Accéder à mon espace direction
            </Link>
            <Link href="#accueil" className={`${styles.btn} ${styles.btnSecondary}`}>
              Retour en haut
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}