import styles from "./VideoSection.module.css";

const videos = [
  {
    id: "presentation",
    title: "Présentation générale d'UNIVIA",
    description: "Découvrez le système complet : dashboard direction, scanner QR, gestion des présences et modules administratifs.",
    thumbnail: "/videos/presentation-thumb.jpg",
    src: "/videos/presentation.mp4",
    duration: "3:42",
  },
  {
    id: "scanner",
    title: "Fonctionnement du scanner QR",
    description: "Démonstration du pointage en temps réel : scan, identification élève, confirmation et synchronisation.",
    thumbnail: "/videos/scanner-thumb.jpg",
    src: "/videos/scanner.mp4",
    duration: "2:15",
  },
  {
    id: "dashboard",
    title: "Consultation du dashboard",
    description: "Navigation dans le tableau de bord : indicateurs, registres, filtres, exports et impression.",
    thumbnail: "/videos/dashboard-thumb.jpg",
    src: "/videos/dashboard.mp4",
    duration: "4:08",
  },
  {
    id: "presences",
    title: "Gestion des présences",
    description: "Suivi des absences, saisie manuelle, historique élève et génération des listes d'absences.",
    thumbnail: "/videos/presences-thumb.jpg",
    src: "/videos/presences.mp4",
    duration: "3:26",
  },
];

export default function VideoSection() {
  return (
    <section id="videos" className={styles.section} aria-labelledby="videos-title">
      <div className={styles.container}>
        <header className={styles.header}>
          <p className={styles.eyebrow}>Démonstration</p>
          <h2 id="videos-title" className={styles.title}>
            Découvrez UNIVIA en action
          </h2>
          <p className={styles.subtitle}>
            Des vidéos courtes pour comprendre chaque aspect du système en quelques minutes.
          </p>
        </header>

        <div className={styles.videoGrid} role="list">
          {videos.map((video) => (
            <article key={video.id} className={styles.videoCard} role="listitem">
              <div className={styles.videoWrapper}>
                <div className={styles.videoPlaceholder} aria-hidden="true">
                  <div className={styles.playButton} aria-label={`Lire la vidéo : ${video.title}`}>
                    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </div>
                  <div className={styles.videoMeta}>
                    <span className={styles.duration}>{video.duration}</span>
                  </div>
                </div>
                <video
                  className={styles.videoElement}
                  poster={video.thumbnail}
                  preload="metadata"
                  playsInline
                  muted
                  aria-label={`Vidéo : ${video.title}`}
                >
                  <source src={video.src} type="video/mp4" />
                  <track kind="captions" src={`${video.src}.vtt`} srcLang="fr" label="Français" default />
                  <p className={styles.fallback}>
                    Votre navigateur ne supporte pas la lecture vidéo.
                    <a href={video.src} download>Télécharger la vidéo</a>
                  </p>
                </video>
              </div>
              <div className={styles.videoInfo}>
                <h3 className={styles.videoTitle}>{video.title}</h3>
                <p className={styles.videoDescription}>{video.description}</p>
              </div>
            </article>
          ))}
        </div>

        <div className={styles.noVideosNotice} aria-live="polite">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
          <p>
            Les vidéos de démonstration seront ajoutées prochainement.
            Cette section est prête à les accueillir dès leur disponibilité.
          </p>
        </div>
      </div>
    </section>
  );
}