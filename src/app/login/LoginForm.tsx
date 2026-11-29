"use client";

import { useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { safeNext } from "@/lib/redirect";
import styles from "./login.module.css";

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

      // A DEV account always enters the platform console, never a remembered
      // tenant deep-link supplied before authentication.
      const destination = body.role === "dev"
        ? body.redirectTo ?? "/platform/schools"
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
      <section className={styles.intro} aria-labelledby="intro-title">
        <div className={styles.brandLockup}>
          <span className={styles.brandMark} aria-hidden="true">U</span>
          <span className={styles.brandName}>UNIVIA</span>
        </div>

        <div className={styles.introContent}>
          <p className={styles.eyebrow}>GESTION SCOLAIRE</p>
          <h1 id="intro-title" className={styles.introTitle}>
            Le suivi de votre établissement, en un seul endroit.
          </h1>
          <p className={styles.introText}>
            Retrouvez les informations utiles à la vie de votre école dans un espace
            de travail sécurisé et organisé.
          </p>

          <div className={styles.featureList} aria-label="Fonctionnalités UNIVIA">
            <div className={styles.feature}>
              <span className={styles.featureIndex}>01</span>
              <span>
                <strong>Vie scolaire</strong>
                <small>Élèves, classes, cours et présences</small>
              </span>
            </div>
            <div className={styles.feature}>
              <span className={styles.featureIndex}>02</span>
              <span>
                <strong>Suivi administratif</strong>
                <small>Équipe et organisation de l’établissement</small>
              </span>
            </div>
            <div className={styles.feature}>
              <span className={styles.featureIndex}>03</span>
              <span>
                <strong>Gestion financière</strong>
                <small>Règlements et dépenses selon vos droits</small>
              </span>
            </div>
          </div>
        </div>

        <p className={styles.introFooter}>Une plateforme pensée pour les établissements.</p>
      </section>

      <section className={styles.access} aria-labelledby="login-title">
        <div className={styles.accessHeader}>
          <span className={styles.accessLabel}>ESPACE DE TRAVAIL</span>
          <span className={styles.secureNote}>
            <span className={styles.secureDot} aria-hidden="true" />
            Connexion sécurisée
          </span>
        </div>

        <form onSubmit={onSubmit} className={styles.card} aria-label="Connexion à UNIVIA">
          <div className={styles.heading}>
            <p className={styles.kicker}>BON RETOUR</p>
            <h2 id="login-title" className={styles.title}>Connectez-vous</h2>
            <p className={styles.subtitle}>
              Utilisez l’adresse e-mail associée à votre invitation UNIVIA.
            </p>
          </div>

          <div className={styles.fields}>
            <div className={styles.field}>
              <label htmlFor="email" className={styles.label}>Adresse e-mail</label>
              <input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                inputMode="email"
                placeholder="nom@etablissement.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className={styles.input}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "login-error" : undefined}
              />
            </div>

            <div className={styles.field}>
              <div className={styles.labelRow}>
                <label htmlFor="password" className={styles.label}>Mot de passe</label>
              </div>
              <div className={styles.passwordWrap}>
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  placeholder="Votre mot de passe"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className={styles.input}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "login-error" : undefined}
                />
                <button
                  type="button"
                  className={styles.passwordToggle}
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                  aria-pressed={showPassword}
                >
                  {showPassword ? "Masquer" : "Afficher"}
                </button>
              </div>
            </div>
          </div>

          {error ? (
            <p id="login-error" className={styles.error} role="alert">
              <span className={styles.errorMark} aria-hidden="true">!</span>
              {error}
            </p>
          ) : null}

          <button type="submit" disabled={pending} className={styles.button}>
            {pending ? (
              <>
                <span className={styles.spinner} aria-hidden="true" />
                Connexion en cours…
              </>
            ) : (
              <>
                Accéder à mon espace
                <span className={styles.buttonArrow} aria-hidden="true">→</span>
              </>
            )}
          </button>

          <p className={styles.inviteNote}>
            Vous venez de recevoir une invitation ? Ouvrez le lien reçu par e-mail
            pour activer votre compte et définir votre mot de passe.
          </p>
        </form>

        <footer className={styles.loginFooter}>
          <span>© 2026 UNIVIA</span>
          <span>Accès réservé au personnel autorisé</span>
        </footer>
      </section>
    </div>
  );
}
