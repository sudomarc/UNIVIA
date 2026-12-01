import styles from "./TargetAudience.module.css";

const audiences = [
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </svg>
    ),
    title: "Fondateurs & responsables d'établissements",
    description:
      "Vue d'ensemble stratégique : taux de présence global, alertes d'absentéisme, suivi budgétaire. Prenez des décisions éclairées avec des données fiables et exportables.",
  },
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
      </svg>
    ),
    title: "Directions scolaires & universitaires",
    description:
      "Gestion quotidienne : planning des cours, consultation des présences par classe, corrections manuelles, génération des cartes QR, impression des listes d'absences.",
  },
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M3 16c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8z" />
        <path d="M7 12h10M7 16h6" />
        <path d="M11 8v4" />
      </svg>
    ),
    title: "Agents de pointage",
    description:
      "Scanner PWA installable ou application mobile : scan rapide, confirmation visuelle, fonctionnement hors ligne avec file d'attente, synchronisation automatique au retour du réseau.",
  },
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
        <polyline points="10 9 9 9 8 9" />
      </svg>
    ),
    title: "Personnel administratif",
    description:
      "Gestion des élèves et des cours, inscription, suivis des classes, saisie des présences, exports pour les rapports officiels et communications aux familles.",
  },
  {
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <line x1="18" y1="20" x2="18" y2="10" />
        <line x1="12" y1="20" x2="12" y2="4" />
        <line x1="6" y1="20" x2="6" y2="14" />
      </svg>
    ),
    title: "Comptables & responsables financiers",
    description:
      "Module scolarité : frais attendus/réglés/soldes par élève, statuts de paiement. Module comptabilité : grand livre unifié, dépenses par catégorie, exports CSV pour la tenue des comptes.",
  },
];

export default function TargetAudience() {
  return (
    <section id="pour-qui" className={styles.section} aria-labelledby="audience-title">
      <div className={styles.container}>
        <header className={styles.header}>
          <p className={styles.eyebrow}>Publics concernés</p>
          <h2 id="audience-title" className={styles.title}>
            Pour qui est conçu UNIVIA ?
          </h2>
          <p className={styles.subtitle}>
            Chaque profil b&eacute;n&eacute;ficie d&apos;outils adapt&eacute;s &agrave; ses responsabilit&eacute;s quotidiennes.
          </p>
        </header>

        <div className={styles.grid} role="list">
          {audiences.map((audience, index) => (
            <article key={index} className={styles.card} role="listitem">
              <div className={styles.iconWrapper} aria-hidden="true">
                {audience.icon}
              </div>
              <h3 className={styles.cardTitle}>{audience.title}</h3>
              <p className={styles.cardDescription}>{audience.description}</p>
            </article>
          ))}
        </div>

        <p className={styles.note}>
          <strong>Note :</strong> UNIVIA ne propose pas d&apos;application destin&eacute;e aux &eacute;l&eacute;ves ni aux parents.
          Le syst&egrave;me est conçu pour les acteurs de l&apos;&eacute;tablissement (direction, agents, administration, comptabilit&eacute;).
          Les &eacute;l&eacute;ves pointent via leur carte QR physique uniquement.
        </p>
      </div>
    </section>
  );
}