"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "@/components/dashboard/Management.module.css";
import {
  PAYMENT_QUEUE_LABELS,
  groupPaymentsByQueue,
  paymentValidationErrorLabel,
  type PaymentQueueItem,
  type PaymentQueueStatus,
} from "@/lib/accounting-workspace";
import { parsePaymentDecision } from "@/lib/payment-validation";

/**
 * Écran de traitement de la validation comptable (#302/#202).
 *
 * Files pending / legacy / rejected du tenant, chargées côté serveur par
 * la page comptabilité (rôle comptable uniquement). Valider/rejeter passe
 * par l'API existante, qui revérifie rôle, tenant et atomicité côté
 * serveur : cet écran ne décide de rien tout seul. Le rejet exige un
 * motif (3 à 500 caractères), validé ici avec la même logique pure que
 * l'API avant l'envoi.
 */

const MONEY = (value: number) =>
  new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";

const QUEUE_ORDER: readonly PaymentQueueStatus[] = ["pending", "legacy", "rejected"];

export default function PaymentValidationQueue({
  slug,
  items: initialItems,
  available,
}: {
  slug: string;
  items: PaymentQueueItem[];
  /** false tant que la migration de validation (#302) n'est pas appliquée. */
  available: boolean;
}) {
  const router = useRouter();
  const [items, setItems] = useState<PaymentQueueItem[]>(initialItems);
  const [activeQueue, setActiveQueue] = useState<PaymentQueueStatus>("pending");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [permissionDenied, setPermissionDenied] = useState(false);

  const queues = useMemo(() => groupPaymentsByQueue(items), [items]);
  const visible = queues[activeQueue];
  const decidable = PAYMENT_QUEUE_LABELS[activeQueue].decidable;

  async function decide(item: PaymentQueueItem, action: "validate" | "reject") {
    const decision = parsePaymentDecision({
      action,
      reason: action === "reject" ? (reasons[item.id] ?? "") : undefined,
    });
    if (!decision.ok) {
      setError(paymentValidationErrorLabel(decision.error));
      return;
    }
    setBusyId(item.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/schools/${encodeURIComponent(slug)}/accounting/payments/${encodeURIComponent(item.id)}/validation`,
        {
          method: "PATCH",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            decision.action === "reject"
              ? { action: "reject", reason: decision.reason }
              : { action: "validate" }
          ),
        }
      );
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        credit_created_gnf?: number;
      };
      if (!response.ok) {
        const code = body.error ?? "decision_impossible";
        if (response.status === 403) setPermissionDenied(true);
        if (code === "paiement_deja_decide") {
          // Décision concurrente : la file locale est périmée, on retire
          // la ligne et on resynchronise depuis le serveur.
          setItems((current) => current.filter((entry) => entry.id !== item.id));
          router.refresh();
        }
        setError(paymentValidationErrorLabel(code));
        return;
      }
      if (decision.action === "validate") {
        setItems((current) => current.filter((entry) => entry.id !== item.id));
        const credit = Number(body.credit_created_gnf ?? 0);
        setNotice(
          credit > 0
            ? `Paiement validé. Trop-perçu de ${MONEY(credit)} porté au crédit de l'étudiant.`
            : "Paiement validé. Le reçu peut maintenant être émis."
        );
      } else {
        setItems((current) =>
          current.map((entry) =>
            entry.id === item.id
              ? { ...entry, status: "rejected" as const, rejectionReason: decision.reason }
              : entry
          )
        );
        setNotice("Paiement rejeté, motif tracé. Il ne compte pas dans les encaissés.");
      }
      router.refresh();
    } catch {
      setError("Réseau indisponible. La décision n'a pas été envoyée, réessaie.");
    } finally {
      setBusyId(null);
    }
  }

  if (!available) {
    return (
      <article className={styles.panel} aria-label="Validation comptable">
        <h2 className={styles.panelTitle}>Validation comptable des paiements</h2>
        <p className={styles.hint} role="status">
          Fonctionnalité non déployée : la migration de validation comptable
          n&apos;est pas encore appliquée sur cet environnement. Les paiements
          restent traités comme historiques en attendant.
        </p>
      </article>
    );
  }

  return (
    <article className={styles.panel} aria-label="Validation comptable">
      <h2 className={styles.panelTitle}>Validation comptable des paiements</h2>
      <p className={styles.hint}>
        Un paiement ne compte dans les encaissés et ne donne droit à un reçu
        qu&apos;après validation explicite de la comptabilité. Le rejet exige
        un motif tracé.
      </p>

      <div className={styles.tabList} role="tablist" aria-label="Files de validation">
        {QUEUE_ORDER.map((status) => (
          <button
            key={status}
            type="button"
            role="tab"
            aria-selected={activeQueue === status}
            className={activeQueue === status ? styles.tabActive : styles.tab}
            onClick={() => setActiveQueue(status)}
          >
            {PAYMENT_QUEUE_LABELS[status].title}
            <span className={styles.tabCount}>{queues[status].length}</span>
          </button>
        ))}
      </div>

      {permissionDenied ? (
        <p role="alert" className={styles.error}>
          Accès refusé : seule la comptabilité peut valider ou rejeter un paiement.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className={styles.success}>
          {notice}
        </p>
      ) : null}

      {visible.length === 0 ? (
        <div className={styles.empty}>{PAYMENT_QUEUE_LABELS[activeQueue].empty}</div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Étudiant</th>
                <th>Frais</th>
                <th>Date</th>
                <th>Montant</th>
                <th>{decidable ? "Décision" : "Motif de rejet"}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((item) => (
                <tr key={item.id}>
                  <td>{item.studentName}</td>
                  <td>{item.feeLabel}</td>
                  <td>{item.receivedOn}</td>
                  <td>{MONEY(item.amountGnf)}</td>
                  <td>
                    {decidable ? (
                      <div className={styles.actions}>
                        <button
                          type="button"
                          className={styles.button}
                          disabled={busyId !== null}
                          onClick={() => void decide(item, "validate")}
                        >
                          {busyId === item.id ? "Traitement…" : "Valider"}
                        </button>
                        <label className={styles.field}>
                          Motif de rejet
                          <input
                            className={styles.input}
                            minLength={3}
                            maxLength={500}
                            value={reasons[item.id] ?? ""}
                            onChange={(event) =>
                              setReasons((current) => ({
                                ...current,
                                [item.id]: event.target.value,
                              }))
                            }
                            placeholder="Motif obligatoire pour rejeter"
                          />
                        </label>
                        <button
                          type="button"
                          className={styles.buttonDanger}
                          disabled={busyId !== null}
                          onClick={() => void decide(item, "reject")}
                        >
                          Rejeter
                        </button>
                      </div>
                    ) : (
                      (item.rejectionReason ?? "—")
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}
