"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import {
  PAYMENT_QUEUE_LABELS,
  groupPaymentsByQueue,
  paymentValidationErrorLabel,
  type PaymentQueueItem,
  type PaymentQueueStatus,
} from "@/lib/accounting-workspace";
import { parsePaymentDecision } from "@/lib/payment-validation";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";

const PAGE_SIZE = 25;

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
  const [rejecting, setRejecting] = useState<PaymentQueueItem | null>(null);
  // Confirmation avant validation unitaire (disposition 2, tranche 3) :
  // récapitulatif, puis seulement l'appel serveur. La masse confirmait déjà.
  const [validating, setValidating] = useState<PaymentQueueItem | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkConfirming, setBulkConfirming] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkFailures, setBulkFailures] = useState<string[]>([]);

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
    setValidating(null);
    setError("");
    setNotice("");
    // Optimiste : la ligne disparaît au clic, rollback si le serveur refuse.
    const snapshot = items;
    if (action === "validate") {
      setItems((current) => current.filter((entry) => entry.id !== item.id));
    } else {
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, status: "rejected" as const, rejectionReason: decision.reason } : entry));
      setRejecting(null);
    }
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
        if (code !== "paiement_deja_decide") setItems(snapshot);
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
      setItems(snapshot);
      setError("Réseau indisponible. La décision n'a pas été envoyée, réessaie.");
    } finally {
      setBusyId(null);
    }
  }

  const selectedItems = visible.filter((item) => selected.has(item.id));
  const selectedTotal = selectedItems.reduce((sum, item) => sum + item.amountGnf, 0);

  /** Validation groupée (#589) : un appel tenant-scopé par ligne,
   *  résultat détaillé, exceptions isolées, aucun échec silencieux. */
  async function validateBulk() {
    if (bulkBusy || selectedItems.length === 0) return;
    setBulkBusy(true);
    setError("");
    setNotice("");
    setBulkFailures([]);
    const failures: string[] = [];
    let succeeded = 0;
    for (const item of selectedItems) {
      try {
        const response = await fetch(
          `/api/schools/${encodeURIComponent(slug)}/accounting/payments/${encodeURIComponent(item.id)}/validation`,
          {
            method: "PATCH",
            credentials: "same-origin",
            cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "validate" }),
          }
        );
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as { error?: string };
          failures.push(`${item.studentName} (${MONEY(item.amountGnf)}) : ${paymentValidationErrorLabel(body.error ?? "decision_impossible")}`);
        } else {
          succeeded += 1;
          setItems((current) => current.filter((entry) => entry.id !== item.id));
        }
      } catch {
        failures.push(`${item.studentName} (${MONEY(item.amountGnf)}) : réseau indisponible`);
      }
    }
    setBulkFailures(failures);
    setNotice(
      failures.length === 0
        ? `${succeeded} paiement(s) validé(s) en masse, aucun échec.`
        : `${succeeded} paiement(s) validé(s), ${failures.length} refusé(s) — détail ci-dessous, ils restent dans la file.`
    );
    setSelected(new Set());
    setBulkConfirming(false);
    setBulkBusy(false);
    router.refresh();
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
    <section className={styles.manager} aria-label="Validation comptable">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Validation</h2>
          <p className={styles.lead}>{queues.pending.length} paiement{queues.pending.length > 1 ? "s" : ""} à valider</p>
        </div>
      </div>

      <div className={styles.tabList} role="tablist" aria-label="Files de validation">
        {QUEUE_ORDER.map((status) => (
          <button
            key={status}
            type="button"
            role="tab"
            aria-selected={activeQueue === status}
            className={activeQueue === status ? styles.tabActive : styles.tab}
            onClick={() => { setActiveQueue(status); setVisibleCount(PAGE_SIZE); }}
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

      {bulkFailures.length > 0 ? (
        <div className={styles.bulkResults} role="status">
          {bulkFailures.map((line) => <span key={line}>Refusé : {line}</span>)}
        </div>
      ) : null}
      {decidable && visible.length > 0 ? (
        <div className={styles.bulkBar}>
          <label>
            <input
              type="checkbox"
              className={styles.queueCheck}
              aria-label="Tout sélectionner"
              checked={selected.size === visible.length && visible.length > 0}
              onChange={(event) =>
                setSelected(event.target.checked ? new Set(visible.map((item) => item.id)) : new Set())
              }
            />{" "}
            Tout
          </label>
          <span className={styles.bulkCount}>
            {selectedItems.length} sélectionné{selectedItems.length > 1 ? "s" : ""} · {MONEY(selectedTotal)}
          </span>
          <button
            type="button"
            className={styles.button}
            disabled={selectedItems.length === 0 || bulkBusy}
            onClick={() => setBulkConfirming(true)}
          >
            Valider la sélection
          </button>
        </div>
      ) : null}
      {visible.length === 0 ? (
        <div className={styles.panel}><EmptyState title={PAYMENT_QUEUE_LABELS[activeQueue].empty} /></div>
      ) : (
        <div className={styles.panel}><div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                {decidable ? <th aria-label="Sélection" /> : null}
                <th>Étudiant</th>
                <th>Frais</th>
                <th>Date</th>
                <th>Montant</th>
                <th>{decidable ? "Décision" : "Motif de rejet"}</th>
              </tr>
            </thead>
            <tbody>
              {visible.slice(0, visibleCount).map((item, index) => (
                <tr key={item.id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                  {decidable ? (
                    <td>
                      <input
                        type="checkbox"
                        className={styles.queueCheck}
                        aria-label={`Sélectionner le paiement de ${item.studentName}`}
                        checked={selected.has(item.id)}
                        onChange={(event) =>
                          setSelected((current) => {
                            const next = new Set(current);
                            if (event.target.checked) next.add(item.id);
                            else next.delete(item.id);
                            return next;
                          })
                        }
                      />
                    </td>
                  ) : null}
                  <td>{item.studentName}</td>
                  <td>{item.feeLabel}</td>
                  <td>{item.receivedOn}</td>
                  <td className={styles.money}>{MONEY(item.amountGnf)}</td>
                  <td>
                    {decidable ? (
                      <div className={styles.actions}>
                        <button
                          type="button"
                          className={styles.button}
                          disabled={busyId !== null}
                          onClick={() => setValidating(item)}
                        >
                          {busyId === item.id ? "Traitement…" : "Valider"}
                        </button>
                        <ActionMenu
                          label={"Plus d'actions pour " + item.studentName}
                          items={[{ label: "Rejeter…", danger: true, disabled: busyId !== null, onSelect: () => setRejecting(item) }]}
                        />
                      </div>
                    ) : (
                      (item.rejectionReason ?? "—")
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div></div>
      )}
      {visible.length > visibleCount ? (
        <div className={styles.pagination}>
          <span className={styles.hint}>{visibleCount} sur {visible.length}</span>
          <button type="button" className={styles.buttonSecondary} onClick={() => setVisibleCount((value) => value + PAGE_SIZE)}>Afficher plus</button>
        </div>
      ) : null}
      <Modal isOpen={bulkConfirming} onClose={() => setBulkConfirming(false)} title="Valider ces paiements ?" size="sm">
        <p className={styles.hint}>
          Confirmation claire : {selectedItems.length} paiement(s), total {MONEY(selectedTotal)}.
          Chaque ligne est revérifiée côté serveur ; les non-conformes restent dans la file avec leur raison.
        </p>
        <ul className={styles.panelList}>
          {selectedItems.slice(0, 20).map((item) => (
            <li key={item.id} className={styles.listRow}>
              <span className={styles.listTitle}>{item.studentName}</span>
              <span className={styles.listMeta}>{item.feeLabel} · {MONEY(item.amountGnf)}</span>
            </li>
          ))}
        </ul>
        <div className={styles.actions}>
          <button type="button" className={styles.buttonSecondary} onClick={() => setBulkConfirming(false)}>Annuler</button>
          <button type="button" className={styles.button} disabled={bulkBusy} onClick={() => void validateBulk()}>
            {bulkBusy ? "Validation…" : `Confirmer (${selectedItems.length})`}
          </button>
        </div>
      </Modal>
      <Modal isOpen={validating !== null} onClose={() => setValidating(null)} title="Valider ce paiement ?" size="sm">
        {validating ? (
          <div className={styles.manager}>
            <p className={styles.hint}>Vérifie avant de valider. Après validation, le reçu peut être émis.</p>
            <dl className={styles.summaryList}>
              <div className={styles.summaryRow}><dt>Étudiant</dt><dd>{validating.studentName}</dd></div>
              <div className={styles.summaryRow}><dt>Frais</dt><dd>{validating.feeLabel}</dd></div>
              <div className={styles.summaryRow}><dt>Reçu le</dt><dd>{validating.receivedOn}</dd></div>
              <div className={`${styles.summaryRow} ${styles.summaryRowTotal}`}><dt>Montant</dt><dd>{MONEY(validating.amountGnf)}</dd></div>
            </dl>
            <div className={styles.actions}>
              <button type="button" className={styles.buttonSecondary} onClick={() => setValidating(null)}>Annuler</button>
              <button type="button" className={styles.button} disabled={busyId !== null} onClick={() => void decide(validating, "validate")}>
                {busyId === validating.id ? "Traitement…" : "Confirmer la validation"}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
      <Modal isOpen={rejecting !== null} onClose={() => setRejecting(null)} title="Rejeter le paiement" size="sm">
        {rejecting ? (
          <form
            className={styles.manager}
            onSubmit={(event) => { event.preventDefault(); void decide(rejecting, "reject"); }}
          >
            <p className={styles.hint}>{rejecting.studentName} · {MONEY(rejecting.amountGnf)}</p>
            <label className={styles.field}>Motif obligatoire pour rejeter
              <input
                className={styles.input}
                required
                minLength={3}
                maxLength={500}
                autoFocus
                value={reasons[rejecting.id] ?? ""}
                onChange={(event) => setReasons((current) => ({ ...current, [rejecting.id]: event.target.value }))}
                placeholder="Motif tracé, communiqué à l'étudiant"
              />
            </label>
            <div className={styles.actions}>
              <button type="button" className={styles.buttonSecondary} onClick={() => setRejecting(null)}>Annuler</button>
              <button type="submit" className={styles.buttonDanger} disabled={busyId !== null}>Rejeter</button>
            </div>
          </form>
        ) : null}
      </Modal>
    </section>
  );
}
