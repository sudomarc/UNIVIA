"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import styles from "./TrialSignupForm.module.css";

/**
 * Formulaire public d'essai libre (#592) : deux champs, aucun champ carte.
 * L'API crée le tenant d'essai et renvoie un lien d'accès immédiat.
 */
export default function TrialSignupForm() {
  const [schoolName, setSchoolName] = useState("");
  const [directorEmail, setDirectorEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{
    slug: string;
    trialEnd: string;
    accessUrl: string;
    schoolName: string;
  } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch("/api/essai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          school_name: schoolName,
          director_email: directorEmail,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        trial?: {
          school?: { name?: string; slug?: string };
          trial_end?: string;
          access_url?: string;
        };
      };
      if (!response.ok || !body.trial) {
        const errors: Record<string, string> = {
          nom_etablissement_invalide: "Renseignez un nom d'établissement valide.",
          email_directeur_invalide: "Renseignez l'adresse e-mail du directeur.",
          directeur_deja_rattache:
            "Ce directeur est déjà rattaché à un établissement (un compte = un établissement).",
          trop_de_requetes: "Trop de demandes. Réessayez dans une minute.",
          configuration_admin_indisponible:
            "L'essai libre n'est pas disponible sur cet environnement pour le moment.",
        };
        setError(errors[body.error ?? ""] ?? "Impossible de démarrer l'essai libre.");
        return;
      }
      setSuccess({
        slug: body.trial.school?.slug ?? "",
        schoolName: body.trial.school?.name ?? schoolName,
        trialEnd: body.trial.trial_end ?? "",
        accessUrl: body.trial.access_url ?? "",
      });
    } catch {
      setError("Serveur injoignable. Vérifiez votre réseau puis réessayez.");
    } finally {
      setPending(false);
    }
  }

  if (success) {
    return (
      <div className={styles.card} role="status">
        <p className={styles.eyebrow}>Essai libre démarré</p>
        <h2 className={styles.title}>{success.schoolName}</h2>
        <p className={styles.text}>
          Votre espace d&apos;essai est prêt sans carte bancaire ni validation
          manuelle. Fin de l&apos;essai :{" "}
          <strong>
            {success.trialEnd
              ? new Date(success.trialEnd).toLocaleDateString("fr-FR")
              : "—"}
          </strong>
          .
        </p>
        <div className={styles.actions}>
          {success.accessUrl ? (
            <a className={styles.primary} href={success.accessUrl}>
              Ouvrir mon espace essai
            </a>
          ) : null}
          <Link className={styles.secondary} href="/demo/etablissement-1">
            Explorer la démo
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form className={styles.card} onSubmit={submit} aria-label="Essai libre UNIVIA">
      <p className={styles.eyebrow}>Sans carte bancaire</p>
      <h2 className={styles.title}>Créer mon essai libre</h2>
      <div className={styles.field}>
        <label htmlFor="trial-school" className={styles.label}>
          Nom de l&apos;établissement
        </label>
        <input
          id="trial-school"
          name="school_name"
          required
          minLength={2}
          maxLength={160}
          value={schoolName}
          onChange={(event) => setSchoolName(event.target.value)}
          className={styles.input}
          placeholder="Ex. Institut Fictif de Conakry"
          autoComplete="organization"
        />
      </div>
      <div className={styles.field}>
        <label htmlFor="trial-email" className={styles.label}>
          E-mail du directeur
        </label>
        <input
          id="trial-email"
          name="director_email"
          type="email"
          required
          value={directorEmail}
          onChange={(event) => setDirectorEmail(event.target.value)}
          className={styles.input}
          placeholder="direction@etablissement.test"
          autoComplete="email"
        />
      </div>
      {error ? (
        <p className={styles.error} role="alert">{error}</p>
      ) : null}
      <button type="submit" className={styles.primary} disabled={pending}>
        {pending ? "Démarrage…" : "Démarrer l'essai libre"}
      </button>
      <p className={styles.note}>
        Aucun paiement, aucune carte, aucune validation manuelle. Les tests
        utilisent uniquement des établissements fictifs.
      </p>
    </form>
  );
}
