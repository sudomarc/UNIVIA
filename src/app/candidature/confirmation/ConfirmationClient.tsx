"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import styles from "../candidate-auth.module.css";

type State = "pending" | "success" | "error";

export default function ConfirmationClient() {
  const params = useSearchParams();
  const tokenHash = params.get("token_hash") ?? "";
  const type = params.get("type") === "email" ? "email" : "signup";
  const invalidLink = tokenHash.length < 20;
  const [state, setState] = useState<State>("pending");
  const [message, setMessage] = useState("Confirmation de votre adresse e-mail…");
  const started = useRef(false);

  useEffect(() => {
    if (invalidLink || started.current) return;
    started.current = true;

    void (async () => {
      try {
        const response = await fetch("/api/admissions/candidates/auth/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ token_hash: tokenHash, type }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          setState("error");
          setMessage(
            body?.error === "token_confirmation_invalide_ou_expire"
              ? "Ce lien a expiré ou a déjà été utilisé. Connectez-vous ou demandez un nouveau lien."
              : "La confirmation a échoué. Réessayez depuis l'e-mail reçu."
          );
          return;
        }
        setState("success");
        setMessage("Votre adresse e-mail est confirmée. Votre espace candidat est ouvert.");
      } catch {
        setState("error");
        setMessage("Le service de confirmation est momentanément indisponible.");
      }
    })();
  }, [invalidLink, tokenHash, type]);

  const displayState: State = invalidLink ? "error" : state;
  const displayMessage = invalidLink
    ? "Lien de confirmation incomplet ou invalide."
    : message;

  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <p className={styles.eyebrow}>PORTAIL CANDIDAT</p>
        <h1>Confirmation de l&apos;adresse e-mail</h1>
        <p className={displayState === "error" ? styles.error : displayState === "success" ? styles.success : styles.muted}>
          {displayMessage}
        </p>
        <div className={styles.actions}>
          <Link className={styles.primary} href="/candidature">Accéder à mon espace</Link>
          <Link className={styles.secondary} href="/candidature/mot-de-passe">Mot de passe oublié</Link>
        </div>
      </section>
    </main>
  );
}
