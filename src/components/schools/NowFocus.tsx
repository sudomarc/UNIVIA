import Link from "next/link";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import home from "@/components/schools/DashboardHome.module.css";
import type { NowFocus as NowFocusData } from "@/lib/work-queue";

/**
 * Écran « maintenant » (#590) : l'action du moment du rôle, en tête de
 * l'accueil, avant la file. Même composant app et démo (parité).
 * `onNavigate` : interception démo, comme SchoolShell.
 */
export default function NowFocus({
  focus,
  onNavigate,
  hero = false,
}: {
  focus: NowFocusData;
  onNavigate?: (href: string) => void;
  hero?: boolean;
}) {
  if (hero) {
    return (
      <section className={`${home.hero} ${home.rise}`} aria-label="Maintenant">
        <p className={home.heroEyebrow}>Maintenant</p>
        <h2 className={home.heroTitle}>{focus.title}</h2>
        <p className={home.heroDetail}>{focus.detail}</p>
        {focus.href && focus.actionLabel ? (
          <Link
            href={focus.href}
            className={home.heroAction}
            onClick={
              onNavigate
                ? (event) => {
                    event.preventDefault();
                    onNavigate(focus.href as string);
                  }
                : undefined
            }
          >
            {focus.actionLabel} →
          </Link>
        ) : null}
      </section>
    );
  }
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
