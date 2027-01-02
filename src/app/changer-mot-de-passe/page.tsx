import type { Metadata } from "next";
import ChangePasswordForm from "./ChangePasswordForm";
import styles from "../login/login.module.css";

export const metadata: Metadata = {
  title: "Changer votre mot de passe",
  robots: { index: false, follow: false },
};

/**
 * Première connexion avec mot de passe temporaire (phase 3 symbiose) :
 * le changement est obligatoire avant tout accès à l'école.
 */
export default function ChangePasswordPage() {
  return (
    <main className={styles.page}>
      <ChangePasswordForm />
    </main>
  );
}
