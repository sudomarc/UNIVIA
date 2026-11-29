import SchoolShell from "@/components/schools/SchoolShell";
import type { SchoolRole } from "@/lib/school-permissions";
import styles from "@/components/schools/SchoolWorkspace.module.css";

type Props = {
  schoolName: string;
  slug: string;
  role: SchoolRole;
  email: string | null;
  title: string;
  description: string;
};

export default function SchoolModulePlaceholder({
  schoolName,
  slug,
  role,
  email,
  title,
  description,
}: Props) {
  return (
    <SchoolShell schoolName={schoolName} slug={slug} role={role} email={email}>
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <p className={styles.eyebrow}>ESPACE ÉTABLISSEMENT · MODULE</p>
            <h1 className={styles.title}>{title}</h1>
            <p className={styles.lead}>{description}</p>
          </div>
          <span className={styles.pill}>À développer</span>
        </header>

        <section className={styles.panel} aria-label={title}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Rubrique prévue</h2>
              <p className={styles.panelHint}>
                Cette section est déjà disponible dans la navigation de l’établissement.
              </p>
            </div>
          </div>
          <div className={styles.empty}>
            Le contenu fonctionnel sera ajouté dans une prochaine étape. Aucune donnée ni
            fonctionnalité n’est simulée sur cette page.
          </div>
        </section>
      </div>
    </SchoolShell>
  );
}
