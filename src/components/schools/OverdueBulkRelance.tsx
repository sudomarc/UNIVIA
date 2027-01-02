"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { formatFrDate } from "@/lib/display-labels";

/**
 * Relance groupée des impayés (#589) : sélection (par classe en un
 * geste ou ligne par ligne), confirmation claire, alertes émises dans
 * l'outbox existante — envoi simulé tant qu'aucun envoi réel n'est
 * décidé (#586). Même composant app et démo ; l'API revérifie tenant
 * et rôle comptable, et ne relance que la sélection demandée.
 */

type Obligation = {
  key: string;
  student_id: string;
  fee_id: string;
  student_name?: string;
  class_name?: string | null;
  due_date: string;
  remaining_gnf: number;
  days_overdue: number;
};

const money = (value: number) =>
  new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";

export default function OverdueBulkRelance({ slug }: { slug: string }) {
  const base = `/api/schools/${encodeURIComponent(slug)}/accounting/overdue`;
  const [rows, setRows] = useState<Obligation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch(base, { credentials: "same-origin", cache: "no-store" });
      const body = (await response.json().catch(() => ({}))) as { overdue?: Obligation[] };
      if (!response.ok) throw new Error("indisponible");
      setRows(
        (body.overdue ?? []).map((row) => ({
          ...row,
          key: row.key ?? `${row.student_id}:${row.fee_id}:${row.due_date}`,
        }))
      );
      setError("");
    } catch {
      setError("Impayés indisponibles pour le moment.");
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const classes = useMemo(
    () => [...new Set(rows.map((row) => row.class_name).filter(Boolean))] as string[],
    [rows]
  );
  const selectedRows = rows.filter((row) => selected.has(row.key));
  const total = selectedRows.reduce((sum, row) => sum + row.remaining_gnf, 0);

  async function run() {
    if (busy || selectedRows.length === 0) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(base, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ obligation_keys: selectedRows.map((row) => row.key) }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        alerted?: number;
        inserted?: number;
        simulated?: boolean;
      };
      if (!response.ok) throw new Error("echec");
      const count = body.alerted ?? body.inserted ?? selectedRows.length;
      setNotice(
        `Relance groupée enregistrée pour ${count} impayé(s) (${money(total)}). Envoi simulé : alertes dans l'outbox, aucun message réel envoyé.`
      );
      setConfirming(false);
      setSelected(new Set());
    } catch {
      setError("La relance groupée n'a pas pu être enregistrée. Rien n'est présenté comme envoyé.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-label="Relance groupée des impayés">
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>Impayés à relancer</h2>
          <p className={styles.panelHint}>
            {rows.length} échéance{rows.length > 1 ? "s" : ""} en retard. Sélectionnez, confirmez, l&apos;alerte part dans l&apos;outbox (envoi simulé).
          </p>
        </div>
      </div>
      {error ? (
        <div className={styles.noticeRow}>
          <p role="alert" className={styles.error}>{error}</p>
          <button type="button" className={styles.buttonSecondary} onClick={() => { setLoading(true); void load(); }}>Réessayer</button>
        </div>
      ) : null}
      {notice ? <p role="status" className={styles.success}>{notice}</p> : null}
      {loading ? (
        <div className={styles.skeletonList} role="status" aria-label="Chargement des impayés">
          {[0, 1, 2].map((row) => (
            <div key={row} className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState title="Aucun impayé" description="Aucune échéance en retard à relancer." />
      ) : (
        <>
          <div className={styles.bulkBar}>
            <label>
              <input
                type="checkbox"
                className={styles.queueCheck}
                aria-label="Tout sélectionner"
                checked={selected.size === rows.length}
                onChange={(event) =>
                  setSelected(event.target.checked ? new Set(rows.map((row) => row.key)) : new Set())
                }
              />{" "}
              Tout
            </label>
            {classes.map((classe) => (
              <button
                key={classe}
                type="button"
                className={styles.buttonSecondary}
                onClick={() =>
                  setSelected(new Set(rows.filter((row) => row.class_name === classe).map((row) => row.key)))
                }
              >
                Classe {classe}
              </button>
            ))}
            <span className={styles.bulkCount}>
              {selected.size} sélectionné{selected.size > 1 ? "s" : ""} · {money(total)}
            </span>
            <button
              type="button"
              className={styles.button}
              disabled={selected.size === 0 || busy}
              onClick={() => setConfirming(true)}
            >
              Relancer la sélection
            </button>
          </div>
          <ul className={`${styles.panelList} u-cascade`}>
            {rows.slice(0, 50).map((row, index) => (
              <li key={row.key} className={styles.listRow} style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                <input
                  type="checkbox"
                  className={styles.queueCheck}
                  aria-label={`Sélectionner ${row.student_name ?? row.student_id}`}
                  checked={selected.has(row.key)}
                  onChange={(event) =>
                    setSelected((current) => {
                      const next = new Set(current);
                      if (event.target.checked) next.add(row.key);
                      else next.delete(row.key);
                      return next;
                    })
                  }
                />
                <div className={styles.listMain}>
                  <span className={styles.listTitle}>{row.student_name ?? "Étudiant"}</span>
                  <span className={styles.listMeta}>
                    {[row.class_name, `échéance ${formatFrDate(row.due_date)}`].filter(Boolean).join(" · ")}
                  </span>
                </div>
                <span className={row.days_overdue >= 30 ? `${styles.agePill} ${styles.agePillOld}` : styles.agePill}>{row.days_overdue} j de retard</span>
                <span className={styles.money}>{money(row.remaining_gnf)}</span>
              </li>
            ))}
          </ul>
          {rows.length > 50 ? (
            <p className={styles.panelHint}>50 premières lignes affichées sur {rows.length} ; la sélection « Tout » couvre l&apos;ensemble.</p>
          ) : null}
        </>
      )}
      <Modal
        isOpen={confirming}
        onClose={() => setConfirming(false)}
        title="Relancer ces impayés ?"
        description="Confirmation claire avant exécution."
      >
        <p className={styles.panelHint}>
          {selectedRows.length} relance(s), total {money(total)}. Alertes journalisées dans l&apos;outbox,
          envoi simulé : aucun SMS/WhatsApp réel ne part.
        </p>
        <ul className={styles.panelList}>
          {selectedRows.slice(0, 20).map((row) => (
            <li key={row.key} className={styles.listRow}>
              <span className={styles.listTitle}>{row.student_name ?? "Étudiant"}</span>
              <span className={styles.listMeta}>{money(row.remaining_gnf)}</span>
            </li>
          ))}
        </ul>
        <div className={styles.actions}>
          <button type="button" className={styles.buttonSecondary} onClick={() => setConfirming(false)}>
            Annuler
          </button>
          <button type="button" className={styles.button} disabled={busy} onClick={() => void run()}>
            {busy ? "Enregistrement…" : `Confirmer (${selectedRows.length})`}
          </button>
        </div>
      </Modal>
    </section>
  );
}
