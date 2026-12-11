import Link from "next/link";
import styles from "./CTA.module.css";
import DemoRequestForm from "./DemoRequestForm";
import { DEMO_SECTION_ID } from "./demoContact";

export default function CTA() {
  return (
    <section id={DEMO_SECTION_ID} className={styles.section} aria-labelledby="cta-title">
      <div className={styles.container}>
        <div className={styles.content}>
          <div className={styles.textContent}>
            <p className={styles.eyebrow}>Demander une démo</p>
            <h2 id="cta-title" className={styles.title}>
              Voyez UNIVIA fonctionner pour votre établissement
            </h2>
            <p className={styles.subtitle}>
              En cinq minutes : une carte étudiante QR, un scan, une présence
              confirmée, puis la vue de la direction. Laissez vos coordonnées,
              sans compte UNIVIA, et l&apos;équipe vous recontacte pour
              organiser la démonstration.
            </p>
          </div>
          <DemoRequestForm />
          <div className={styles.actions}>
            <Link href="/login" className={`${styles.btn} ${styles.btnSecondary}`}>
              Connexion des utilisateurs autorisés
            </Link>
            <Link href="#fonctionnalites" className={`${styles.btn} ${styles.btnSecondary}`}>
              Explorer les fonctionnalités
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
