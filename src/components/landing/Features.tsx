import styles from "./Features.module.css";

const featureGroups = [
  {
    category: "Pointage intelligent",
    features: [
      { title: "Identification par QR", description: "Scan rapide et fiable des cartes élèves via caméra navigateur ou application native." },
      { title: "Association cours actif", description: "Le serveur détermine automatiquement le cours en cours selon la classe de l'élève et l'horaire." },
      { title: "Validation serveur", description: "Chaque pointage est validé côté serveur avec horodatage précis (fuseau Conakry)." },
      { title: "Anti-doublon", description: "Protection contre les scans multiples d'une même carte pour un même cours." },
      { title: "Confirmation explicite", description: "L'agent valide visuellement le résultat avant l'enregistrement définitif." },
    ],
  },
  {
    category: "Suivi des présences",
    features: [
      { title: "Consultation temps réel", description: "Vue immédiate des présents, non pointés et absents par classe, cours et date." },
      { title: "Historique par élève", description: "Parcours complet de présence de chaque élève avec filtres date, classe, cours." },
      { title: "Saisie manuelle", description: "Correction et ajout de présences selon les autorisations (motif obligatoire)." },
      { title: "Exports CSV", description: "Téléchargement des listes de présence et d'absence avec filtres appliqués." },
      { title: "Impression dédiée", description: "Mise en page optimisée pour l'impression des registres d'appel et absences." },
    ],
  },
  {
    category: "Gestion académique & financière",
    features: [
      { title: "Élèves & cours", description: "Gestion complète des étudiants, classes (niveau, option, département), cours et enseignants." },
      { title: "Frais de scolarité", description: "Attendus, réglés, soldes et statuts par élève avec filtres classe et statut (réglé/partiel/impayé)." },
      { title: "Comptabilité", description: "Grand livre unifié (recettes frais + dépenses), solde, dépenses par catégorie, période." },
      { title: "Règlements", description: "Enregistrement des paiements élèves avec détection de doublons (même élève + frais + montant + date)." },
      { title: "Dépenses", description: "Saisie des dépenses de l'établissement avec catégories et export CSV du grand livre." },
    ],
  },
  {
    category: "Outils direction & cartes",
    features: [
      { title: "Indicateurs du jour", description: "Effectif, présents, scans, cours prévus — vue d'ensemble en un coup d'œil." },
      { title: "Génération cartes QR", description: "Création et impression des cartes élèves par classe ou promotion (format PNG optimisé)." },
      { title: "Absences imprimables", description: "Listes d'absences (cours terminés sans scan) prêtes à imprimer ou exporter." },
      { title: "Filtres multiples", description: "Date, classe, cours, élève — tous combinables pour affiner les vues et exports." },
      { title: "Rôles ADMIN/DEV", description: "Gestion des accès : administration standard et rôle développeur pour le jeu de test 24/7." },
    ],
  },
];

export default function Features() {
  return (
    <section id="fonctionnalites" className={styles.section} aria-labelledby="features-title">
      <div className={styles.container}>
        <header className={styles.header}>
          <p className={styles.eyebrow}>Fonctionnalités</p>
          <h2 id="features-title" className={styles.title}>
            Ce que UNIVIA fait pour votre établissement
          </h2>
          <p className={styles.subtitle}>
            Des outils concrets pour le pointage, le suivi, la gestion académique et financière.
          </p>
        </header>

        <div className={styles.groups} role="list">
          {featureGroups.map((group, groupIndex) => (
            <article key={groupIndex} className={styles.group} role="listitem">
              <header className={styles.groupHeader}>
                <h3 className={styles.groupTitle}>{group.category}</h3>
              </header>
              <ul className={styles.featureList}>
                {group.features.map((feature, featureIndex) => (
                  <li key={featureIndex} className={styles.featureItem}>
                    <div className={styles.featureIcon} aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M20 6L9 17l-5-5" />
                      </svg>
                    </div>
                    <div className={styles.featureContent}>
                      <h4 className={styles.featureTitle}>{feature.title}</h4>
                      <p className={styles.featureDescription}>{feature.description}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}