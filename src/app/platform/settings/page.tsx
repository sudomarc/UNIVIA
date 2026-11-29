
import styles from "@/components/platform/PlatformConsole.module.css";

export const metadata = { title: "Paramètres — Super Admin UNIVIA" };

export default function PlatformSettingsPage() {
  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.eyebrow}>Configuration de la plateforme</p>
          <h1 className={styles.title}>Paramètres</h1>
          <p className={styles.lead}>Informations sur la configuration centrale d’UNIVIA.</p>
        </div>
      </header>
      <section className={styles.panel}>
        <div className={styles.emptyState}>
          <h2 className={styles.emptyTitle}>Aucun paramètre global modifiable</h2>
          <p className={styles.emptyText}>
            Le backend actuel ne définit pas encore de registre de paramètres généraux. Cette rubrique reste volontairement en lecture seule : aucun interrupteur ni réglage fictif n’est présenté. Les clés et paramètres d’environnement restent gérés côté serveur, jamais depuis cette interface.
          </p>
        </div>
      </section>
    </div>
  );
}
