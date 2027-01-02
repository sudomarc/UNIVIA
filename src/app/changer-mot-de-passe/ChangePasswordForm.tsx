"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import styles from "../login/login.module.css";

export default function ChangePasswordForm() {
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (next.length < 12) {
      setError("Le nouveau mot de passe doit faire au moins 12 caractères.");
      return;
    }
    if (next !== confirm) {
      setError("La confirmation ne correspond pas.");
      return;
    }
    if (next === current) {
      setError("Choisissez un mot de passe différent du temporaire.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_password: current,
          new_password: next,
          confirm_password: confirm,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(
          data.error === "mot_de_passe_actuel_incorrect"
            ? "Mot de passe temporaire incorrect."
            : data.error === "mot_de_passe_compromis"
              ? "Ce mot de passe a déjà fuité ailleurs, choisissez-en un autre."
              : "Changement impossible, réessayez.",
        );
        return;
      }
      router.push("/login");
    } catch {
      setError("Changement impossible, réessayez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={styles.card}>
      <h1>Choisissez votre mot de passe</h1>
      <p>
        Vous vous êtes connecté avec un mot de passe temporaire. Choisissez
        votre mot de passe personnel pour continuer.
      </p>
      <label htmlFor="current">Mot de passe temporaire</label>
      <input
        id="current"
        type="password"
        required
        autoComplete="current-password"
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
        className={styles.input}
      />
      <label htmlFor="next">Nouveau mot de passe (12 caractères minimum)</label>
      <input
        id="next"
        type="password"
        required
        autoComplete="new-password"
        value={next}
        onChange={(e) => setNext(e.target.value)}
        className={styles.input}
      />
      <label htmlFor="confirm">Confirmer le nouveau mot de passe</label>
      <input
        id="confirm"
        type="password"
        required
        autoComplete="new-password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        className={styles.input}
      />
      {error ? <p role="alert">{error}</p> : null}
      <button type="submit" disabled={busy} className={styles.button}>
        {busy ? "Enregistrement…" : "Enregistrer et continuer"}
      </button>
    </form>
  );
}
