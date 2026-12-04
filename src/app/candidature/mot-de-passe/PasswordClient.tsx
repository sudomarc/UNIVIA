"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import styles from "../candidate-auth.module.css";

export default function PasswordClient() {
  const params = useSearchParams();
  const tokenHash = params.get("token_hash") ?? "";
  const hasRecoveryToken = tokenHash.length >= 20;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function requestReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admissions/candidates/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(body?.error === "configuration_manquante"
          ? "La récupération de mot de passe n'est pas configurée sur cet environnement."
          : "La demande n'a pas pu être enregistrée. Vérifiez l'adresse saisie.");
        return;
      }
      setNotice("Si cette adresse correspond à un compte candidat, une instruction de récupération sera envoyée.");
    } catch {
      setError("Le service est momentanément indisponible.");
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admissions/candidates/auth/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token_hash: tokenHash, password }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(body?.error === "token_recuperation_invalide_ou_expire"
          ? "Ce lien a expiré ou a déjà été utilisé. Demandez un nouveau lien."
          : "Le mot de passe n'a pas pu être mis à jour.");
        return;
      }
      setNotice("Mot de passe mis à jour. Vous pouvez vous connecter.");
      setPassword("");
    } catch {
      setError("Le service est momentanément indisponible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <p className={styles.eyebrow}>PORTAIL CANDIDAT</p>
        <h1>{hasRecoveryToken ? "Choisir un nouveau mot de passe" : "Mot de passe oublié"}</h1>

        {error ? <p role="alert" className={styles.error}>{error}</p> : null}
        {notice ? <p role="status" className={styles.success}>{notice}</p> : null}

        {hasRecoveryToken ? (
          <form className={styles.form} onSubmit={resetPassword}>
            <label className={styles.field}>Nouveau mot de passe (8 caractères minimum)
              <input
                className={styles.input}
                type="password"
                required
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <div className={styles.actions}>
              <button type="submit" className={styles.primary} disabled={busy}>Mettre à jour</button>
              <Link className={styles.secondary} href="/candidature">Retour à la connexion</Link>
            </div>
          </form>
        ) : (
          <form className={styles.form} onSubmit={requestReset}>
            <label className={styles.field}>Adresse e-mail du compte candidat
              <input
                className={styles.input}
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <div className={styles.actions}>
              <button type="submit" className={styles.primary} disabled={busy}>Demander un lien</button>
              <Link className={styles.secondary} href="/candidature">Retour à la connexion</Link>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
