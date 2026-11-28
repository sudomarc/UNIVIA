"use client";

import { useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { safeNext } from "@/lib/redirect";
import styles from "./login.module.css";

const ERROR_LABELS: Record<string, string> = {
  identifiants_invalides: "Email ou mot de passe incorrect.",
  acces_non_autorise: "Ce compte n'a pas d'accès actif à un établissement.",
  champs_requis: "Renseignez l'email et le mot de passe.",
};

export default function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedNext = searchParams.get("next");
  const next = requestedNext ? safeNext(requestedNext) : null;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const body = await res.json().catch(() => ({ error: "erreur" })) as { error?: string; redirectTo?: string };
      if (!res.ok) {
        setError(ERROR_LABELS[body.error ?? ""] ?? "Connexion impossible.");
        return;
      }
      router.replace(next ?? body.redirectTo ?? "/dashboard");
    } catch {
      setError("Réseau indisponible. Réessayez.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className={styles.card} aria-label="Connexion à UNIVIA">
      <p className={styles.brand}>UNIVIA · Gestion scolaire</p>
      <h1 className={styles.subtitle}>Connexion à votre espace</h1>

      <label htmlFor="email" className={styles.label}>
        Email
      </label>
      <input
        id="email"
        type="email"
        required
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className={styles.input}
      />

      <label htmlFor="password" className={styles.label}>
        Mot de passe
      </label>
      <input
        id="password"
        type="password"
        required
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className={styles.input}
      />

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      <button type="submit" disabled={pending} className={styles.button}>
        {pending ? "Connexion…" : "Se connecter"}
      </button>
    </form>
  );
}
