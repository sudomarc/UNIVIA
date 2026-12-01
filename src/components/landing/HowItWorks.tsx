import styles from "./HowItWorks.module.css";

const steps = [
  {
    number: "01",
    title: "Une carte QR pour chaque élève",
    description:
      "Chaque élève reçoit une carte physique dotée d'un code QR unique, identifiant son profil (nom, classe, établissement). La carte est infalsifiable et ne contient aucune donnée sensible.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="2" y="4" width="20" height="16" rx="2" />
        <path d="M6 8h12M6 12h12M6 16h8" />
        <line x1="10" y1="4" x2="10" y2="4.01" strokeWidth="4" />
        <line x1="14" y1="4" x2="14" y2="4.01" strokeWidth="4" />
      </svg>
    ),
  },
  {
    number: "02",
    title: "Un scan au moment du cours",
    description:
      "L'agent de pointage utilise le scanner (PWA ou application mobile) pour lire le QR code. Le serveur identifie l'élève, détermine le cours actif selon sa classe et propose la confirmation. L'agent valide le pointage.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M3 16c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8z" />
        <path d="M7 12h10M7 16h6" />
        <path d="M11 8v4" />
      </svg>
    ),
  },
  {
    number: "03",
    title: "Un suivi centralisé",
    description:
      "La direction consulte en temps réel les présences, absences et historiques par classe, cours ou élève. Les exports CSV et l'impression des listes d'absences sont disponibles en un clic.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M9 11l3 3L22 4" />
        <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
      </svg>
    ),
  },
];

export default function HowItWorks() {
  return (
    <section id="comment-ca-marche" className={styles.section} aria-labelledby="how-title">
      <div className={styles.container}>
        <header className={styles.header}>
          <p className={styles.eyebrow}>Fonctionnement</p>
          <h2 id="how-title" className={styles.title}>
            Comment ça marche ?
          </h2>
          <p className={styles.subtitle}>
            Trois étapes simples pour un suivi des présences fiable et automatisé.
          </p>
        </header>

        <div className={styles.steps} role="list">
          {steps.map((step, index) => (
            <article key={index} className={styles.step} role="listitem">
              <div className={styles.stepNumber}>
                <span className={styles.number}>{step.number}</span>
              </div>
              <div className={styles.iconWrapper} aria-hidden="true">
                {step.icon}
              </div>
              <h3 className={styles.stepTitle}>{step.title}</h3>
              <p className={styles.stepDescription}>{step.description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}