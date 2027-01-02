
"use client";

import Link from "next/link";
import { useState, type CSSProperties, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { safeNext } from "@/lib/redirect";
import styles from "./login.module.css";
import UniviaLogo from "@/components/brand/UniviaLogo";

const ERROR_LABELS: Record<string, string> = {
  identifiants_invalides: "Adresse e-mail ou mot de passe incorrect.",
  acces_non_autorise: "Ce compte n'a pas d'accès actif à un établissement.",
  champs_requis: "Renseignez votre adresse e-mail et votre mot de passe.",
  trop_de_requetes: "Trop de tentatives. Attendez une minute avant de réessayer.",
};

export default function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedNext = searchParams.get("next");
  const next = requestedNext ? safeNext(requestedNext) : null;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const body = (await res.json().catch(() => ({ error: "erreur" }))) as {
        error?: string;
        role?: string;
        redirectTo?: string;
      };

      if (!res.ok) {
        setError(ERROR_LABELS[body.error ?? ""] ?? "Connexion impossible. Réessayez.");
        return;
      }

      // DEV always enters the platform console; ignore stale tenant deep-links.
      const destination = body.role === "dev"
        ? "/platform/schools"
        : next ?? body.redirectTo ?? "/dashboard";
      router.replace(destination);
    } catch {
      setError("Connexion au serveur impossible. Vérifiez votre réseau puis réessayez.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.layout}>
      <form onSubmit={onSubmit} className={styles.card} aria-label="Connexion à UNIVIA">
        <div className={styles.brandLockup}>
          <UniviaLogo variant="icon" size={60} />
          <span className={styles.brandName}>UNIVIA</span>
        </div>
        <h1 id="login-title" className={styles.title}>Bon retour</h1>
        <div className={`${styles.fields} u-cascade`}>
          <div className={styles.field} style={{ "--u-cascade-index": 0 } as CSSProperties}>
            <label htmlFor="email" className={styles.label}>Adresse e-mail</label>
            <input id="email" name="email" type="email" required autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="email" placeholder="nom@etablissement.com" value={email} onChange={(event) => setEmail(event.target.value)} className={styles.input} aria-invalid={Boolean(error)} aria-describedby={error ? "login-error" : undefined} />
          </div>
          <div className={styles.field} style={{ "--u-cascade-index": 1 } as CSSProperties}>
            <label htmlFor="password" className={styles.label}>Mot de passe</label>
            <div className={styles.passwordWrap}>
              <input id="password" name="password" type={showPassword ? "text" : "password"} required autoComplete="current-password" placeholder="Votre mot de passe" value={password} onChange={(event) => setPassword(event.target.value)} className={styles.input} aria-invalid={Boolean(error)} aria-describedby={error ? "login-error" : undefined} />
              <button type="button" className={styles.passwordToggle} onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"} aria-pressed={showPassword}>{showPassword ? "Masquer" : "Afficher"}</button>
            </div>
          </div>
        </div>
        {error ? <p id="login-error" className={styles.error} role="alert">{error}</p> : null}
        <button type="submit" disabled={pending} aria-busy={pending} className={`${styles.button} u-pressable`}>
          {pending ? <><span className={styles.spinner} aria-hidden="true" />Connexion…</> : "Se connecter"}
        </button>
        <p className={styles.inviteNote}>Invitation reçue ? Ouvrez le lien de l&apos;e-mail pour activer votre compte.</p>
      </form>
      <p className={styles.demoAccess}>
        <Link href="/demo" prefetch>Explorer Demo 1</Link>
      </p>
    </div>
  );
}
