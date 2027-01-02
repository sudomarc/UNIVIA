"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./lien.module.css";
import { attendanceStatusLabel } from "@/lib/display-labels";

type Consultation = {
  read_only: true;
  school: { name: string; slug: string };
  student: { id: string; nom: string; prenom: string | null; matricule: string | null };
  allowed_scopes: string[];
  expires_at: string;
  attendance: Array<{ id: string; scanned_at: string; statut: string; source: string }>;
  results: Array<{
    id: string;
    average: number | null;
    credits_earned: number | null;
    decision: string | null;
    published_at: string | null;
  }>;
};

/**
 * Lien parent sans compte (#591) : consultation lecture seule.
 *
 * Le token arrive dans l'URL (partagé par WhatsApp/SMS) ; il est retiré
 * de la barre d'adresse dès l'ouverture puis envoyé en POST, jamais
 * re-loggé. Aucune action d'écriture n'est proposée : consultation
 * seule, aucune demande, aucun paiement, aucun message.
 */
export default function ParentMagicLinkPage() {
  const [consultation, setConsultation] = useState<Consultation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(true);
  const redeemed = useRef(false);

  useEffect(() => {
    if (redeemed.current) return;
    redeemed.current = true;
    const params = new URLSearchParams(window.location.search);
    const token = params.get("t");
    // Retirer le token de l'URL avant tout autre traitement.
    if (params.has("t")) {
      params.delete("t");
      const rest = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${rest ? `?${rest}` : ""}`
      );
    }
    if (!token) {
      void Promise.resolve().then(() => {
        setError("Lien incomplet : ouvrez le lien complet reçu par WhatsApp ou SMS.");
        setPending(false);
      });
      return;
    }
    (async () => {
      try {
        const response = await fetch("/api/parent/consultation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
          consultation?: Consultation;
        };
        if (!response.ok || !body.consultation) {
          setError(
            body.error === "trop_de_requetes"
              ? "Trop de tentatives. Attendez une minute avant de réessayer."
              : "Lien invalide, expiré ou révoqué. Demandez un nouveau lien à l'établissement."
          );
          return;
        }
        setConsultation(body.consultation);
      } catch {
        setError("Serveur injoignable. Vérifiez votre réseau puis réessayez.");
      } finally {
        setPending(false);
      }
    })();
  }, []);

  if (pending) {
    return (
      <main className={styles.page}>
        <p className={styles.pending} role="status">Vérification du lien…</p>
      </main>
    );
  }

  if (error || !consultation) {
    return (
      <main className={styles.page}>
        <div className={styles.card} role="alert">
          <h1 className={styles.title}>Consultation parent</h1>
          <p className={styles.text}>{error ?? "Lien invalide."}</p>
        </div>
      </main>
    );
  }

  const studentName = [consultation.student.prenom, consultation.student.nom]
    .filter(Boolean)
    .join(" ");

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <p className={styles.eyebrow}>{consultation.school.name}</p>
        <h1 className={styles.title}>Consultation — {studentName}</h1>
        <p className={styles.readOnly} role="note">
          Consultation seule : aucune demande, justificatif ou paiement
          n&apos;est possible depuis ce lien. Contactez le secrétariat de
          l&apos;établissement pour toute démarche.
        </p>
        <p className={styles.meta}>
          Valable jusqu&apos;au{" "}
          {new Date(consultation.expires_at).toLocaleDateString("fr-FR")}
          {consultation.student.matricule
            ? ` · N° ${consultation.student.matricule}`
            : ""}
        </p>

        {consultation.allowed_scopes.includes("presence") ? (
          <section className={styles.section} aria-labelledby="presence-title">
            <h2 id="presence-title" className={styles.sectionTitle}>Présences récentes</h2>
            {consultation.attendance.length === 0 ? (
              <p className={styles.text}>Aucun pointage récent.</p>
            ) : (
              <ul className={styles.list}>
                {consultation.attendance.slice(0, 20).map((row) => (
                  <li key={row.id} className={styles.item}>
                    <span>{new Date(row.scanned_at).toLocaleString("fr-FR")}</span>
                    <span className={styles.tag}>{attendanceStatusLabel(row.statut)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {consultation.allowed_scopes.includes("results_published") ? (
          <section className={styles.section} aria-labelledby="results-title">
            <h2 id="results-title" className={styles.sectionTitle}>Résultats publiés</h2>
            {consultation.results.length === 0 ? (
              <p className={styles.text}>Aucun résultat publié pour le moment.</p>
            ) : (
              <ul className={styles.list}>
                {consultation.results.map((row) => (
                  <li key={row.id} className={styles.item}>
                    <span>
                      {row.average !== null ? `Moyenne ${row.average}/20` : "Résultat"}
                      {row.credits_earned !== null ? ` · ${row.credits_earned} crédits` : ""}
                      {row.decision ? ` · ${row.decision}` : ""}
                    </span>
                    <span className={styles.meta}>
                      {row.published_at
                        ? new Date(row.published_at).toLocaleDateString("fr-FR")
                        : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
      </div>
    </main>
  );
}
