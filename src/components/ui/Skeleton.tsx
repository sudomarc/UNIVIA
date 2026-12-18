import styles from "./Skeleton.module.css";

/** Squelette de chargement : la structure répond au clic, les données suivent. */
export function Skeleton({
  width,
  height = 16,
  radius = 8,
  className = "",
}: {
  width?: number | string;
  height?: number | string;
  radius?: number;
  className?: string;
}) {
  return (
    <span
      className={`${styles.skeleton} ${className}`}
      style={{ width: width ?? "100%", height, borderRadius: radius }}
      aria-hidden="true"
    />
  );
}

/** Écran type : grand titre, boîte d'actions, groupe de lignes. */
export function ScreenSkeleton() {
  return (
    <div className={styles.screen} aria-busy="true" aria-label="Chargement">
      <Skeleton width={220} height={34} radius={10} />
      <Skeleton width={140} height={15} radius={6} />
      <div className={styles.group}>
        <Skeleton height={52} radius={0} />
        <Skeleton height={52} radius={0} />
        <Skeleton height={52} radius={0} />
      </div>
      <div className={styles.group}>
        <Skeleton height={52} radius={0} />
        <Skeleton height={52} radius={0} />
      </div>
    </div>
  );
}
