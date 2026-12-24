import styles from "./UniviaLoader.module.css";

type UniviaLoaderProps = {
  /** libellé discret affiché sous le wordmark */
  label?: string;
  /** plein écran (défaut) ou intégré dans un bloc */
  fullscreen?: boolean;
};

/**
 * Écran de chargement UNIVIA — premium minimal, niveau Apple/Microsoft/Nvidia.
 * Fond bleu nuit profond, le U-coche se dessine au trait en douceur (blanc
 * puis pointe or), wordmark en capitales espacées qui se resserre, fine
 * barre indéterminée. Boucle calme de 3,2 s, prefers-reduced-motion respecté.
 * Direction validée par Patrick le 2026-12-24 (remplace la version exagérée).
 */
export default function UniviaLoader({ label = "Chargement", fullscreen = true }: UniviaLoaderProps) {
  return (
    <div
      className={fullscreen ? styles.screen : styles.inline}
      role="status"
      aria-live="polite"
      aria-label={`${label} UNIVIA`}
    >
      <div className={styles.stage} aria-hidden="true">
        <svg className={styles.mark} viewBox="0 0 64 64">
          <rect className={styles.tile} width="64" height="64" rx="15" />
          <path
            className={styles.uPath}
            pathLength={100}
            d="M19 14 V33 C19 41.5 24 47 30.5 47 C35.5 47 39 44 40.5 39.5 L50 20"
          />
          <path className={styles.goldPath} pathLength={100} d="M44.5 31 L50 20" />
        </svg>
        <div className={styles.word}>UNIVIA</div>
        <div className={styles.sub}>{label}</div>
        <div className={styles.track}>
          <div className={styles.bar} />
        </div>
      </div>
    </div>
  );
}
