"use client";

import { useState, type FormEvent } from "react";
import styles from "@/components/dashboard/Management.module.css";

export default function AccountSecurityWorkspace() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (newPassword.length < 12 || new TextEncoder().encode(newPassword).length > 72) {
      setError("Le nouveau mot de passe doit contenir au moins 12 caractères et 72 octets UTF-8 maximum.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("La confirmation ne correspond pas au nouveau mot de passe.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/auth/password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        const labels: Record<string, string> = {
          champs_invalides: "Vérifiez la longueur du nouveau mot de passe et sa confirmation.",
          mot_de_passe_actuel_incorrect: "Le mot de passe actuel est incorrect.",
          mot_de_passe_compromis: "Ce mot de passe a déjà été découvert dans une fuite de données publique. Veuillez en choisir un autre, non exposé sur un autre service.",
          session_requise: "Votre session a expiré. Reconnectez-vous.",
          session_invalide: "La session n'a pas pu être renouvelée. Reconnectez-vous.",
          modification_mot_de_passe_impossible: "Le changement de mot de passe a échoué.",
          trop_de_requetes: "Trop de tentatives. Réessayez dans une minute.",
        };
        throw new Error(labels[body.error ?? ""] ?? "Le changement de mot de passe a échoué.");
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice("Mot de passe modifié. Utilisez-le lors de votre prochaine connexion.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le changement de mot de passe a échoué.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="account-security-title">
      <div className={styles.panelHeader}>
        <div>
          <h2 id="account-security-title" className={styles.panelTitle}>Sécurité du compte</h2>
          <p className={styles.panelHint}>Le mot de passe actuel est vérifié avant toute modification. Il n&apos;est jamais affiché ni conservé dans le profil.</p>
        </div>
      </div>
      <form onSubmit={submit} className={styles.panelBody}>
        <div className={styles.editorGrid}>
          <label className={styles.field}>Mot de passe actuel
            <input className={styles.input} type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
          </label>
          <label className={styles.field}>Nouveau mot de passe
            <input className={styles.input} type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
          </label>
          <label className={styles.field}>Confirmer le nouveau mot de passe
            <input className={styles.input} type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
          </label>
        </div>
        <p className={styles.panelHint} style={{ marginTop: 12 }}>Minimum 12 caractères. Évitez de réutiliser un mot de passe déjà utilisé sur un autre service.</p>
        {error ? <p role="alert" className={styles.error} style={{ marginTop: 12 }}>{error}</p> : null}
        {notice ? <p role="status" className={styles.notice} style={{ marginTop: 12 }}>{notice}</p> : null}
        <div className={styles.actions} style={{ marginTop: 14 }}>
          <button type="submit" className={styles.button} disabled={busy || !currentPassword || !newPassword || !confirmPassword}>
            {busy ? "Modification…" : "Modifier le mot de passe"}
          </button>
        </div>
      </form>
    </section>
  );
}
