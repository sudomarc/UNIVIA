import styles from "./Applications.module.css";

const apps = [
  {
    id: "dashboard",
    name: "Dashboard Web",
    tagline: "Espace direction — gestion et consultation",
    description:
      "Interface complète pour la direction : indicateurs du jour, registres de présence par classe/cours, suivi des absences, gestion des élèves et des cours, génération des cartes QR, modules scolarité et comptabilité, exports et impressions.",
    features: [
      "Vue d'ensemble temps réel",
      "Registres avec filtres multiples",
      "Gestion élèves, cours, classes",
      "Cartes QR génération/impression",
      "Scolarité : frais, règlements, soldes",
      "Comptabilité : grand livre, dépenses",
      "Exports CSV & impressions dédiées",
      "Rôles ADMIN / DEV",
    ],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="2" y="3" width="20" height="14" rx="2" />
        <path d="M8 21h8M12 17v4" />
        <line x1="6" y1="9" x2="18" y2="9" />
        <line x1="6" y1="13" x2="18" y2="13" />
        <line x1="6" y1="17" x2="10" y2="17" />
      </svg>
    ),
    preview: (
      <div className={styles.dashboardPreview} aria-hidden="true">
        <div className={styles.previewBar} />
        <div className={styles.previewBar} />
        <div className={styles.previewBar} />
        <div className={`${styles.previewBar} ${styles.short}`} />
      </div>
    ),
  },
  {
    id: "scanner",
    name: "Scanner PWA",
    tagline: "Pointage en salle — navigateur & installable",
    description:
      "Progressive Web App installable depuis le navigateur. Utilise le décodage natif `BarcodeDetector` (Chrome/Android) sans librairie à télécharger. Fallback `html5-qrcode` à la demande. Caméra prioritaire, repères de cadrage, navigation inférieure (Accueil/Scanner/Historique). File hors ligne persistante (IndexedDB), synchronisation auto au retour réseau, vérification périodique 45s.",
    features: [
      "Installable (PWA)",
      "BarcodeDetector natif (0 Ko)",
      "Fallback html5-qrcode à la demande",
      "Repères de cadrage QR",
      "Navigation Accueil/Scanner/Historique",
      "File hors ligne IndexedDB",
      "Sync auto + vérification 45s",
      "État EN ATTENTE explicite",
    ],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M3 16c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8z" />
        <path d="M7 12h10M7 16h6" />
        <path d="M11 8v4" />
      </svg>
    ),
    preview: (
      <div className={styles.scannerPreview} aria-hidden="true">
        <div className={styles.cameraView}>
          <svg viewBox="0 0 120 120" className={styles.qrGuide}>
            <path
              d="M20 20h30M20 20v30M70 20h-30M70 20v30M20 100h30M20 100v-30M70 100h-30M70 100v-30"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              fill="none"
            />
          </svg>
        </div>
        <div className={styles.navDots}>
          <span />
          <span className={styles.active} />
          <span />
        </div>
      </div>
    ),
  },
  {
    id: "mobile",
    name: "Application Mobile",
    tagline: "Android natif — scan & sync différée",
    description:
      "Application React Native / Expo pour Android. Scan natif via caméra, même file hors ligne et logique de synchronisation que la PWA. Build APK via GitHub Actions (workflow `build-apk.yml`). Distribution via artefacts GitHub ou releases. Mêmes API, même base, même contrat de synchronisation.",
    features: [
      "React Native / Expo",
      "Scan caméra natif",
      "Même file hors ligne (IndexedDB)",
      "Sync au premier plan + 45s",
      "Build APK GitHub Actions",
      "Distribution artefacts/releases",
      "API & base partagées",
      "Même contrat de sync",
    ],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="5" y="2" width="14" height="20" rx="2" />
        <path d="M12 18h.01" />
      </svg>
    ),
    preview: (
      <div className={styles.mobilePreview} aria-hidden="true">
        <div className={styles.mobileScreen}>
          <div className={styles.mobileHeaderBar} />
          <div className={styles.mobileContent}>
            <div className={styles.mobileRow} />
            <div className={styles.mobileRow} />
            <div className={`${styles.mobileRow} ${styles.short}`} />
          </div>
          <div className={styles.mobileNav}>
            <span />
            <span className={styles.active} />
            <span />
          </div>
        </div>
      </div>
    ),
  },
  {
    id: "qr",
    name: "Cartes QR Élèves",
    tagline: "Support physique — identification fiable",
    description:
      "Cartes PVC format carte de crédit ou badge. QR code unique par élève (identifiant non prévisible). Recto : nom, classe, établissement, QR. Verso : mode d'emploi, contact établissement. Génération par lot depuis le dashboard (PNG optimisés impression). Réimpression individuelle possible. Aucune donnée sensible dans le QR — le serveur valide code + cours + anti-doublon.",
    features: [
      "Format carte de crédit / badge",
      "QR unique non prévisible",
      "Recto : infos + QR, Verso : aide",
      "Génération par lot (dashboard)",
      "PNG optimisés impression",
      "Réimpression individuelle",
      "Aucune donnée sensible dans QR",
      "Validation serveur systématique",
    ],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="2" y="4" width="20" height="16" rx="2" />
        <path d="M6 8h12M6 12h12M6 16h8" />
        <line x1="10" y1="4" x2="10" y2="4.01" strokeWidth="4" />
        <line x1="14" y1="4" x2="14" y2="4.01" strokeWidth="4" />
      </svg>
    ),
    preview: (
      <div className={styles.qrCardPreview} aria-hidden="true">
        <div className={styles.cardTop}>
          <div className={styles.cardName} />
          <div className={styles.cardClass} />
        </div>
        <div className={styles.cardQR} />
        <div className={styles.cardBottom}>
          <div className={styles.cardLine} />
          <div className={`${styles.cardLine} ${styles.short}`} />
        </div>
      </div>
    ),
  },
];

export default function Applications() {
  return (
    <section id="applications" className={styles.section} aria-labelledby="apps-title">
      <div className={styles.container}>
        <header className={styles.header}>
          <p className={styles.eyebrow}>Applications</p>
          <h2 id="apps-title" className={styles.title}>
            Les surfaces d&apos;UNIVIA
          </h2>
          <p className={styles.subtitle}>
            Quatre composants complémentaires pour couvrir tout le cycle de présence :
            direction, agents, mobilité, support physique.
          </p>
        </header>

        <div className={styles.grid} role="list">
          {apps.map((app) => (
            <article key={app.id} className={styles.card} role="listitem">
              <div className={styles.previewWrapper} aria-hidden="true">
                {app.preview}
              </div>
              <div className={styles.cardContent}>
                <div className={styles.iconWrapper} aria-hidden="true">
                  {app.icon}
                </div>
                <div className={styles.cardHeader}>
                  <h3 className={styles.cardTitle}>{app.name}</h3>
                  <p className={styles.cardTagline}>{app.tagline}</p>
                </div>
                <p className={styles.cardDescription}>{app.description}</p>
                <ul className={styles.featureList}>
                  {app.features.map((feature, fIndex) => (
                    <li key={fIndex} className={styles.featureItem}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M20 6L9 17l-5-5" />
                      </svg>
                      {feature}
                    </li>
                  ))}
                </ul>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}