import type { Metadata } from "next";
import { Suspense } from "react";
import ConfirmationClient from "./ConfirmationClient";
import styles from "../candidate-auth.module.css";

export const metadata: Metadata = {
  title: "Confirmation candidat",
  robots: { index: false, follow: false },
};

export default function CandidateConfirmationPage() {
  return (
    <Suspense fallback={(
      <main className={styles.page} aria-hidden="true">
        <section className={styles.card}>
          <div className={styles.skeletonList}>
            <span className={styles.skeletonLine} />
            <span className={styles.skeletonLineShort} />
          </div>
        </section>
      </main>
    )}>
      <ConfirmationClient />
    </Suspense>
  );
}
