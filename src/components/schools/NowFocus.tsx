import Link from "next/link";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import type { NowFocus as NowFocusData } from "@/lib/work-queue";

/**
 * Écran « maintenant » (#590) : l'action du moment du rôle, en tête de
 * l'accueil, avant la file. Même composant app et démo (parité).
 * `onNavigate` : interception démo, comme SchoolShell.
 */
export default function NowFocus({
  focus,
  onNavigate,
}: {
  focus: NowFocusData;
  onNavigate?: (href: string) => void;
}) {
  return (
    <section className={styles.panel} aria-label="Maintenant">
      <div className={styles.panelHeader}>
        <div>
          <p className={styles.eyebrow}>MAINTENANT</p>
          <h2 className={styles.panelTitle}>{focus.title}</h2>
          <p className={styles.panelHint}>{focus.detail}</p>
        </div>
        {focus.href && focus.actionLabel ? (
          <Link
            href={focus.href}
            className={styles.button}
            onClick={
              onNavigate
                ? (event) => {
                    event.preventDefault();
                    onNavigate(focus.href as string);
                  }
                : undefined
            }
          >
            {focus.actionLabel}
          </Link>
        ) : null}
      </div>
    </section>
  );
}
