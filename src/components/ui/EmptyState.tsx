import styles from "./EmptyState.module.css";

/** État vide soigné : une phrase claire, une action possible, rien d'autre. */
export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className={styles.root}>
      {icon ? <span className={styles.icon} aria-hidden="true">{icon}</span> : null}
      <p className={styles.title}>{title}</p>
      {description ? <p className={styles.description}>{description}</p> : null}
      {action ? <div className={styles.action}>{action}</div> : null}
    </div>
  );
}
