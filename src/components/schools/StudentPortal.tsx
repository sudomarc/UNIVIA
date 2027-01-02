"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import Link from "next/link";
import {
  PORTAL_DECISION_LABELS,
  PORTAL_DOCUMENT_TYPE_LABELS,
  formatGnf,
  resolveStudentPortalViewState,
} from "@/lib/student-portal";
import styles from "./StudentPortal.module.css";
import { CountUp } from "@/components/ui/motion";

/**
 * Page mobile du portail Étudiant (#203) : dossier strictement
 * personnel renvoyé par l'API tenant, identité résolue côté serveur
 * par le lien compte ↔ étudiant. Résultats publiés, documents valides
 * et solde personnel uniquement ; aucun identifiant client n'est
 * envoyé. Conçue mobile d'abord, réseau limité toléré (états
 * chargement / hors ligne / réessai explicites).
 */

type PortalData = {
  school: { name: string; slug: string };
  profile: {
    nom: string;
    prenom: string | null;
    matricule: string | null;
    email: string | null;
  };
  results: {
    id: string;
    average: number | string | null;
    credits_earned: number | null;
    decision: string | null;
    published_at: string | null;
  }[];
  documents: {
    id: string;
    document_type: string;
    reference: string;
    issued_at: string | null;
  }[];
  finance: {
    collected_gnf: number;
    payments: {
      id: string;
      montant_gnf: number;
      recu_le: string | null;
    }[];
    pending_payments?: {
      id: string;
      montant_gnf: number;
      recu_le: string | null;
    }[];
  };
};

function formatDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

export default function StudentPortal({ slug }: { slug: string }) {
  const [data, setData] = useState<PortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [httpStatus, setHttpStatus] = useState<number | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const online = useSyncExternalStore(
    (onChange) => {
      window.addEventListener("online", onChange);
      window.addEventListener("offline", onChange);
      return () => {
        window.removeEventListener("online", onChange);
        window.removeEventListener("offline", onChange);
      };
    },
    () => navigator.onLine,
    () => true
  );

  const load = useCallback(async () => {
    setLoading(true);
    setErrorCode(null);
    setHttpStatus(null);
    try {
      const response = await fetch(
        `/api/schools/${encodeURIComponent(slug)}/student-portal`,
        { credentials: "same-origin", cache: "no-store" }
      );
      const body = (await response.json().catch(() => ({}))) as
        | PortalData
        | { error?: string };
      if (!response.ok) {
        setHttpStatus(response.status);
        setErrorCode("error" in body ? (body.error ?? null) : null);
        setData(null);
        return;
      }
      setData(body as PortalData);
    } catch {
      setHttpStatus(null);
      setErrorCode("reseau");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Load the personal dossier from the tenant API on mount.
    void load();
  }, [load]);

  // Téléchargement personnel (#203) : URL signée courte émise par le
  // serveur après contrôle du lien compte ↔ étudiant.
  const downloadDocument = useCallback(
    async (documentId: string) => {
      setDownloadError(null);
      try {
        const response = await fetch(
          `/api/schools/${encodeURIComponent(slug)}/student-portal/documents/${encodeURIComponent(documentId)}/download`,
          { credentials: "same-origin", cache: "no-store" }
        );
        const body = (await response.json().catch(() => ({}))) as { url?: string };
        if (!response.ok || !body.url) {
          setDownloadError("Téléchargement indisponible pour ce document.");
          return;
        }
        window.location.assign(body.url);
      } catch {
        setDownloadError("Réseau indisponible. Réessayez dans un instant.");
      }
    },
    [slug]
  );

  const state = resolveStudentPortalViewState({
    loading,
    httpStatus,
    errorCode,
    online,
    hasData: data !== null,
  });

  if (state !== "ready" || !data) {
    const messages: Record<string, { title: string; text: string }> = {
      loading: {
        title: "Mon dossier",
        text: "Chargement…",
      },
      "session-required": {
        title: "Connexion requise",
        text: "Connecte-toi avec le compte associé à ton dossier.",
      },
      "not-linked": {
        title: "Compte non associé",
        text: "Votre compte n'est pas encore associé à un dossier. Contactez la scolarité.",
      },
      "not-deployed": {
        title: "Bientôt disponible",
        text: "Le portail étudiant n'est pas encore activé.",
      },
      "permission-denied": {
        title: "Accès refusé",
        text: "Chaque étudiant ne voit que ses propres informations.",
      },
      offline: {
        title: "Hors ligne",
        text: "Votre dossier se chargera dès le retour du réseau.",
      },
      error: {
        title: "Dossier indisponible",
        text: "Impossible de charger ton dossier pour le moment. Réessaie dans un instant.",
      },
    };
    const message = messages[state] ?? messages.error;
    return (
      <main className={styles.page}>
        <section className={styles.card} aria-live="polite">
          <h1 className={styles.title}>{message.title}</h1>
          {state === "loading" ? (
            <div role="status" aria-label="Chargement de ton dossier">
              <span className={styles.skeletonLine} />
              <span className={styles.skeletonLineShort} />
            </div>
          ) : (
            <p className={styles.text}>{message.text}</p>
          )}
          {state === "session-required" ? (
            <Link className={styles.button} href="/login">
              Se connecter
            </Link>
          ) : state !== "loading" ? (
            <button type="button" className={styles.button} onClick={() => void load()}>
              Réessayer
            </button>
          ) : null}
        </section>
      </main>
    );
  }

  const fullName = [data.profile.prenom, data.profile.nom].filter(Boolean).join(" ");
  return (
    <main className={`${styles.page} u-cascade`}>
      <header className={styles.header} style={{ "--u-cascade-index": 0 } as CSSProperties}>
        <p className={styles.eyebrow}>{data.school.name}</p>
        <h1 className={styles.title}>{fullName}</h1>
        <p className={styles.text}>
          {data.profile.matricule ? `Matricule ${data.profile.matricule}` : "Mon dossier étudiant"}
          {data.profile.email ? ` · ${data.profile.email}` : ""}
        </p>
        {!online ? (
          <p className={styles.offline} role="status">
            Hors ligne — dernier chargement affiché.
          </p>
        ) : null}
        <p className={styles.text}>
          Consultation uniquement : pour un paiement, une attestation ou
          une contestation, passez au guichet de l&apos;école.
        </p>
      </header>

      <section className={styles.card} aria-label="Résultats publiés" style={{ "--u-cascade-index": 1 } as CSSProperties}>
        <h2 className={styles.cardTitle}>Résultats</h2>
        {data.results.length === 0 ? (
          <p className={styles.text}>Aucun résultat publié.</p>
        ) : (
          <ul className={styles.list}>
            {data.results.map((result) => (
              <li key={result.id} className={styles.row}>
                <span>
                  {result.decision
                    ? (PORTAL_DECISION_LABELS[result.decision] ?? result.decision)
                    : "Résultat publié"}
                  {result.published_at ? (
                    <span className={styles.meta}>
                      {" "}
                      · publié le {formatDate(result.published_at)}
                    </span>
                  ) : null}
                </span>
                <strong>
                  {result.average !== null ? `Moyenne ${result.average}` : ""}
                  {result.credits_earned !== null
                    ? ` · ${result.credits_earned} crédits`
                    : ""}
                </strong>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.card} aria-label="Mes paiements" style={{ "--u-cascade-index": 2 } as CSSProperties}>
        <h2 className={styles.cardTitle}>Paiements</h2>
        <p className={styles.total}><CountUp value={data.finance.collected_gnf} suffix=" GNF" /></p>
        {data.finance.payments.length === 0 ? (
          <p className={styles.text}>Aucun paiement validé.</p>
        ) : (
          <ul className={styles.list}>
            {data.finance.payments.map((payment) => (
              <li key={payment.id} className={styles.row}>
                <span>
                  Paiement
                  {payment.recu_le ? (
                    <span className={styles.meta}>
                      {" "}
                      · {formatDate(payment.recu_le)}
                    </span>
                  ) : null}
                </span>
                <strong>{formatGnf(payment.montant_gnf)}</strong>
              </li>
            ))}
          </ul>
        )}
        {(data.finance.pending_payments ?? []).length > 0 ? (
          <>
            <h3 className={styles.cardTitle}>Paiements en attente</h3>
            <ul className={styles.list}>
              {(data.finance.pending_payments ?? []).map((payment) => (
                <li key={payment.id} className={styles.row}>
                  <span>
                    En attente de validation par la comptabilité
                    {payment.recu_le ? (
                      <span className={styles.meta}>
                        {" "}
                        · {formatDate(payment.recu_le)}
                      </span>
                    ) : null}
                  </span>
                  <strong>{formatGnf(payment.montant_gnf)}</strong>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>

      <section className={styles.card} aria-label="Mes documents" style={{ "--u-cascade-index": 3 } as CSSProperties}>
        <h2 className={styles.cardTitle}>Documents</h2>
        {data.documents.length === 0 ? (
          <p className={styles.text}>Aucun document valide.</p>
        ) : (
          <ul className={styles.list}>
            {data.documents.map((document) => (
              <li key={document.id} className={styles.row}>
                <span>
                  {PORTAL_DOCUMENT_TYPE_LABELS[document.document_type] ??
                    document.document_type}
                  {document.issued_at ? (
                    <span className={styles.meta}>
                      {" "}
                      · {formatDate(document.issued_at)}
                    </span>
                  ) : null}
                </span>
                <span>
                  <strong>{document.reference}</strong>{" "}
                  <button
                    type="button"
                    className={styles.button}
                    onClick={() => void downloadDocument(document.id)}
                  >
                    Télécharger
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {downloadError ? (
          <p className={styles.text} role="alert">{downloadError}</p>
        ) : null}
        <p className={styles.text}>
          <a
            className={styles.button}
            href={`/api/schools/${encodeURIComponent(slug)}/student-portal/transcript`}
          >
            Relevé de résultats publiés (PDF)
          </a>
        </p>
        <p className={styles.meta}>
          Document de consultation versionné, basé sur vos résultats
          publiés. Il ne vaut pas relevé officiel tant que
          l&apos;établissement n&apos;a pas validé son modèle.
        </p>
      </section>
    </main>
  );
}
