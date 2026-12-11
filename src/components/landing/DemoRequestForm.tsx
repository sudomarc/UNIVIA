"use client";

import { useState, type FormEvent } from "react";
import styles from "./DemoRequestForm.module.css";
import {
  DEMO_CONTACT_EMAIL,
  buildDemoMailto,
  buildDemoRequestText,
  type DemoRequestFields,
} from "./demoContact";

const EMPTY_FIELDS: DemoRequestFields = {
  establishment: "",
  name: "",
  contact: "",
  message: "",
};

/**
 * Formulaire court de demande de démo (issue #416).
 *
 * Sans backend nouveau : à l'envoi, le message composé s'ouvre dans le
 * logiciel de messagerie du visiteur, adressé à l'adresse configurée via
 * NEXT_PUBLIC_DEMO_CONTACT_EMAIL. Si cette adresse n'est pas encore
 * configurée, le message composé est affiché avec un bouton pour le copier,
 * plutôt que d'être envoyé vers une coordonnée inventée.
 */
export default function DemoRequestForm() {
  const [fields, setFields] = useState<DemoRequestFields>(EMPTY_FIELDS);
  const [composedText, setComposedText] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function update(field: keyof DemoRequestFields) {
    return (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
    ) => {
      setFields((prev) => ({ ...prev, [field]: event.target.value }));
      setComposedText(null);
      setCopied(false);
    };
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const mailto = buildDemoMailto(fields);
    if (mailto) {
      window.location.href = mailto;
      return;
    }
    setComposedText(buildDemoRequestText(fields));
  }

  async function handleCopy() {
    if (!composedText) return;
    try {
      await navigator.clipboard.writeText(composedText);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <div className={styles.row}>
        <label className={styles.field}>
          <span className={styles.label}>Établissement</span>
          <input
            className={styles.input}
            name="establishment"
            autoComplete="organization"
            required
            value={fields.establishment}
            onChange={update("establishment")}
            placeholder="Université, institut…"
          />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Votre nom</span>
          <input
            className={styles.input}
            name="name"
            autoComplete="name"
            required
            value={fields.name}
            onChange={update("name")}
            placeholder="Nom et fonction"
          />
        </label>
      </div>
      <label className={styles.field}>
        <span className={styles.label}>Comment vous recontacter</span>
        <input
          className={styles.input}
          name="contact"
          autoComplete="email"
          required
          value={fields.contact}
          onChange={update("contact")}
          placeholder="E-mail ou numéro de téléphone"
        />
      </label>
      <label className={styles.field}>
        <span className={styles.label}>Message (optionnel)</span>
        <textarea
          className={styles.textarea}
          name="message"
          rows={3}
          value={fields.message}
          onChange={update("message")}
          placeholder="Effectif, ville, questions…"
        />
      </label>
      <button type="submit" className={styles.submit}>
        Demander une démo
      </button>
      <p className={styles.note}>
        {DEMO_CONTACT_EMAIL
          ? "L'envoi ouvre votre messagerie avec le message déjà rédigé : il ne reste qu'à l'envoyer. Aucun compte UNIVIA n'est nécessaire."
          : "Aucun compte UNIVIA n'est nécessaire. L'adresse de contact n'est pas encore configurée sur ce site : le message composé s'affichera ici pour être copié."}
      </p>
      {composedText ? (
        <div className={styles.composed}>
          <p className={styles.composedTitle}>
            Votre demande est prête. Copiez-la et envoyez-la à l&apos;équipe UNIVIA
            par le canal que vous utilisez habituellement.
          </p>
          <textarea
            className={styles.composedText}
            readOnly
            rows={9}
            value={composedText}
            aria-label="Message de demande de démo composé"
          />
          <button type="button" className={styles.copy} onClick={handleCopy}>
            {copied ? "Message copié" : "Copier le message"}
          </button>
        </div>
      ) : null}
    </form>
  );
}
