"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";

type CreditEntry = {
  id: string;
  entry_type: "credit_created" | "credit_applied" | "credit_cancelled" | "credit_expired" | "correction";
  amount_gnf: number | string;
  payment_id?: string | null;
  fee_id?: string | null;
  expires_on?: string | null;
  reason?: string | null;
  created_at: string;
};

type CreditLedger = {
  balance_gnf: number;
  ledger_balance_gnf: number;
  expired_pending_gnf: number;
  entries: CreditEntry[];
};

const MONEY = (value: number) =>
  new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";

const ENTRY_LABELS: Record<CreditEntry["entry_type"], string> = {
  credit_created: "Crédit créé",
  credit_applied: "Affecté aux frais",
  credit_cancelled: "Crédit annulé",
  credit_expired: "Crédit expiré",
  correction: "Correction",
};

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((body as { error?: string }).error ?? "erreur");
  }
  return body as T;
}

function errorMessage(code: string): string {
  if (code === "permission_finance_requise") {
    return "Vous n'avez pas l'autorisation de consulter ou modifier ces crédits.";
  }
  if (code === "trop_de_requetes") {
    return "Trop de demandes. Réessayez dans une minute.";
  }
  return "Impossible de charger ou modifier le crédit étudiant. Réessayez.";
}

export default function StudentCreditPanel({
  slug,
  studentId,
  studentName,
  canManage,
}: {
  slug: string;
  studentId: string;
  studentName: string;
  canManage: boolean;
}) {
  const [ledger, setLedger] = useState<CreditLedger | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmation, setConfirmation] = useState<"apply" | "expire" | null>(null);
  const [revision, setRevision] = useState(0);
  const applyKey = useRef<string | null>(null);
  const busyRef = useRef(false);

  const endpoint = useMemo(
    () =>
      `/api/schools/${encodeURIComponent(slug)}/accounting/students/${encodeURIComponent(studentId)}/credit`,
    [slug, studentId]
  );

  useEffect(() => {
    const controller = new AbortController();

    void fetch(endpoint, {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(readJson<CreditLedger>)
      .then((result) => {
        if (!controller.signal.aborted) setLedger(result);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setLedger(null);
          setError(errorMessage(cause instanceof Error ? cause.message : "erreur"));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [endpoint, revision]);

  async function runAction(action: "apply" | "expire") {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    setConfirmation(null);
    try {
      let body: { action: "expire" } | { idempotency_key: string };
      if (action === "expire") {
        body = { action: "expire" };
      } else {
        applyKey.current ??= `ui:${studentId}:${crypto.randomUUID()}`;
        body = { idempotency_key: applyKey.current };
      }
      const result = await readJson<{
        allocations?: Array<{ applied_gnf: number; remaining_due_gnf: number }>;
        expired_gnf?: number;
      }>(
        await fetch(endpoint, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
      );
      if (action === "apply") applyKey.current = null;

      if (action === "expire") {
        setNotice(
          result.expired_gnf
            ? `${MONEY(result.expired_gnf)} de crédit expiré clôturé dans le registre.`
            : "Aucun crédit expiré à clôturer."
        );
      } else {
        const applied = (result.allocations ?? []).reduce(
          (sum, allocation) => sum + Number(allocation.applied_gnf ?? 0),
          0
        );
        setNotice(
          applied
            ? `${MONEY(applied)} de crédit affecté aux frais exigibles.`
            : "Aucun frais exigible à régler avec ce crédit."
        );
      }
      setLoading(true);
      setRevision((value) => value + 1);
    } catch (cause) {
      setError(errorMessage(cause instanceof Error ? cause.message : "erreur"));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <article className={styles.panel} aria-label={`Crédit étudiant de ${studentName}`}>
      <div className={styles.panelHeader}>
        <div>
          <h3 className={styles.panelTitle}>Crédit étudiant</h3>
          <p className={styles.panelHint}>
            Consultation réservée à la comptabilité · {studentName}
          </p>
        </div>
      </div>
      {loading ? (
        <div className={styles.skeletonList} role="status" aria-label="Chargement du registre de crédit">
          <div className={styles.skeletonRow}><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
        </div>
      ) : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {ledger ? (
        <>
          <div className={styles.panelBody}>
            <p>
              Solde utilisable : <strong className={styles.money}>{MONEY(Number(ledger.balance_gnf))}</strong>
            </p>
            {ledger.expired_pending_gnf > 0 ? (
              <p className={styles.panelHint}>
                Crédit arrivé à échéance à clôturer : {MONEY(Number(ledger.expired_pending_gnf))}
              </p>
            ) : null}
          </div>
          {canManage ? (
            <div className={styles.actions}>
              {Number(ledger.balance_gnf) > 0 ? (
                <button
                  type="button"
                  className={styles.button}
                  onClick={() => setConfirmation("apply")}
                  disabled={busy || loading}
                >
                  Affecter le crédit aux frais exigibles
                </button>
              ) : null}
              {Number(ledger.expired_pending_gnf) > 0 ? (
                <button
                  type="button"
                  className={styles.buttonSecondary}
                  onClick={() => setConfirmation("expire")}
                  disabled={busy || loading}
                >
                  Clôturer le crédit expiré
                </button>
              ) : null}
            </div>
          ) : null}
          {confirmation ? (
            <div className={styles.demoNotice} role="group" aria-label="Confirmation d'opération de crédit">
              <p className={styles.panelHint}>
                {confirmation === "expire"
                  ? "Cette écriture clôturera définitivement les lots expirés. Le registre sera conservé."
                  : "Le crédit sera affecté automatiquement aux frais exigibles selon les règles comptables."}
              </p>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.buttonSecondary}
                  onClick={() => setConfirmation(null)}
                  disabled={busy}
                >
                  Retour
                </button>
                <button
                  type="button"
                  className={confirmation === "expire" ? styles.buttonDanger : styles.button}
                  onClick={() => void runAction(confirmation)}
                  disabled={busy}
                >
                  {busy ? "Traitement…" : "Confirmer"}
                </button>
              </div>
            </div>
          ) : null}
          {ledger.entries.length ? (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr><th>Date</th><th>Écriture</th><th>Montant</th><th>Échéance</th><th>Motif</th></tr>
                </thead>
                <tbody>
                  {[...ledger.entries].reverse().map((entry, index) => (
                    <tr key={entry.id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                      <td>{new Date(entry.created_at).toLocaleDateString("fr-FR")}</td>
                      <td>{ENTRY_LABELS[entry.entry_type]}</td>
                      <td className={styles.money}>
                        {entry.entry_type === "credit_created" || entry.entry_type === "correction" ? "+" : "−"}
                        {MONEY(Number(entry.amount_gnf))}
                      </td>
                      <td>{entry.expires_on ?? "—"}</td>
                      <td>{entry.reason ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className={styles.empty}>Aucune écriture de crédit pour cet étudiant.</div>
          )}
        </>
      ) : null}
      {notice ? <p className={styles.success} role="status">{notice}</p> : null}
    </article>
  );
}
