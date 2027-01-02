"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type CSSProperties } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { installmentPlanErrorLabel } from "@/lib/payment-method";

/**
 * Échéanciers étudiants (#313) : comptabilité seule.
 *
 * Modifier crée une nouvelle révision du plan sur le reste dû exact,
 * annuler clôt les versements en attente — dans les deux cas avec un
 * motif écrit conservé dans l'historique, jamais de suppression.
 * L'obligation d'un plan annulé retombe sur le frais lui-même (#316).
 */

type Installment = {
  id: string;
  student_id: string;
  fee_id: string;
  student_name: string | null;
  fee_label: string | null;
  installment_number: number;
  total_installments: number;
  amount_gnf: number;
  due_date: string;
  status: string;
  plan_revision?: number | null;
};

type Plan = {
  key: string;
  studentId: string;
  feeId: string;
  studentName: string;
  feeLabel: string;
  revision: number;
  entries: Installment[];
  totalGnf: number;
};

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    const error = new Error(
      installmentPlanErrorLabel(body.error ?? "erreur")
    ) as Error & { code?: string; status?: number };
    error.code = body.error;
    error.status = response.status;
    throw error;
  }
  return body as T;
}

function money(value: number): string {
  return `${new Intl.NumberFormat("fr-FR").format(value)} GNF`;
}

export default function InstallmentPlanManager({
  slug,
  role,
}: {
  slug: string;
  role: string;
}) {
  const base = `/api/schools/${encodeURIComponent(slug)}/accounting/installment-plans`;
  const [installments, setInstallments] = useState<Installment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [notDeployed, setNotDeployed] = useState(false);
  const [editing, setEditing] = useState<{ plan: Plan; action: "modify" | "cancel" } | null>(
    null
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await readJson<{ installments: Installment[] }>(
        await fetch(base, { credentials: "same-origin", cache: "no-store" })
      );
      setInstallments(result.installments);
      setNotDeployed(false);
    } catch (cause) {
      const code = (cause as { code?: string }).code;
      if (code === "fonctionnalite_non_deployee") setNotDeployed(true);
      setError(cause instanceof Error ? cause.message : "Échéanciers indisponibles.");
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    if (role !== "accountant") return;
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load, role]);

  const plans = useMemo<Plan[]>(() => {
    const grouped = new Map<string, Plan>();
    for (const entry of installments) {
      if (entry.status !== "pending") continue;
      const key = `${entry.student_id}:${entry.fee_id}`;
      const plan = grouped.get(key) ?? {
        key,
        studentId: entry.student_id,
        feeId: entry.fee_id,
        studentName: entry.student_name ?? "Étudiant",
        feeLabel: entry.fee_label ?? "Frais",
        revision: entry.plan_revision ?? 1,
        entries: [],
        totalGnf: 0,
      };
      plan.entries.push(entry);
      plan.totalGnf += entry.amount_gnf;
      plan.revision = Math.max(plan.revision, entry.plan_revision ?? 1);
      grouped.set(key, plan);
    }
    for (const plan of grouped.values()) {
      plan.entries.sort((a, b) => a.installment_number - b.installment_number);
    }
    return [...grouped.values()];
  }, [installments]);

  const historyCount = installments.filter(
    (entry) => entry.status === "cancelled" || entry.status === "superseded"
  ).length;

  if (role !== "accountant") {
    return (
      <section className={styles.manager} aria-label="Échéanciers étudiants">
        <div className={styles.panel}>
          <EmptyState
            title="Accès refusé"
            description="Les échéanciers individuels sont réservés à la comptabilité."
          />
        </div>
      </section>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || busy) return;
    const form = new FormData(event.currentTarget);
    const reason = String(form.get("reason") ?? "").trim();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await readJson(
        await fetch(base, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            student_id: editing.plan.studentId,
            fee_id: editing.plan.feeId,
            action: editing.action,
            reason,
            ...(editing.action === "modify"
              ? {
                  count: Number(form.get("count")),
                  first_due_date: String(form.get("first_due_date") ?? ""),
                  interval_days: Number(form.get("interval_days")),
                }
              : {}),
          }),
        })
      );
      setNotice(
        editing.action === "modify"
          ? "Échéancier modifié : nouvelle révision créée sur le reste dû, ancienne conservée dans l'historique."
          : "Échéancier annulé : l'obligation retombe sur le frais, historique conservé."
      );
      setEditing(null);
      await load();
    } catch (cause) {
      const code = (cause as { code?: string }).code;
      if (code === "fonctionnalite_non_deployee") setNotDeployed(true);
      setError(cause instanceof Error ? cause.message : "Changement impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.manager} aria-label="Échéanciers étudiants">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Échéanciers</h2>
          <p className={styles.lead}>
            {plans.length} plan{plans.length > 1 ? "s" : ""} actif
            {plans.length > 1 ? "s" : ""}
            {historyCount
              ? ` · ${historyCount} versement${historyCount > 1 ? "s" : ""} en historique`
              : ""}
          </p>
        </div>
        <div className={styles.headerActions}>
          <ActionMenu
            label="Plus d'actions"
            items={[{ label: "Actualiser", disabled: loading, onSelect: () => void load() }]}
          />
        </div>
      </div>
      {notDeployed ? (
        <div className={styles.panel}>
          <EmptyState
            title="Fonctionnalité non déployée"
            description="La modification des échéanciers n'est pas encore activée sur cet environnement."
          />
        </div>
      ) : null}
      {error && !notDeployed ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className={styles.success}>
          {notice}
        </p>
      ) : null}
      {loading ? (
        <div className={styles.panel}>
          <div className={styles.skeletonList} aria-hidden="true">
            <div className={styles.skeletonRow}>
              <span className={styles.skeletonLine} />
              <span className={styles.skeletonLineShort} />
            </div>
          </div>
        </div>
      ) : null}
      {!loading && !notDeployed && plans.length === 0 ? (
        <div className={styles.panel}>
          <EmptyState
            title="Aucun échéancier actif"
            description="Les plans de versements des étudiants apparaîtront ici."
          />
        </div>
      ) : null}
      {!loading && plans.length > 0 ? (
        <div className={styles.panel}>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Étudiant</th>
                  <th>Frais</th>
                  <th>Versements restants</th>
                  <th>Prochaine échéance</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {plans.map((plan, index) => (
                  <tr key={plan.key} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                    <td>
                      <strong>{plan.studentName}</strong>
                      <br />
                      <span className={styles.hint}>Révision {plan.revision}</span>
                    </td>
                    <td>{plan.feeLabel}</td>
                    <td>
                      {plan.entries.length} · {money(plan.totalGnf)}
                    </td>
                    <td>
                      {new Intl.DateTimeFormat("fr-FR", {
                        dateStyle: "medium",
                        timeZone: "Africa/Conakry",
                      }).format(new Date(`${plan.entries[0].due_date}T12:00:00Z`))}
                    </td>
                    <td>
                      <div className={styles.actions}>
                        <button
                          type="button"
                          className={styles.buttonSecondary}
                          onClick={() => setEditing({ plan, action: "modify" })}
                        >
                          Modifier
                        </button>
                        <button
                          type="button"
                          className={styles.buttonSecondary}
                          onClick={() => setEditing({ plan, action: "cancel" })}
                        >
                          Annuler le plan
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {editing ? (
        <Modal
          isOpen
          onClose={() => setEditing(null)}
          title={
            editing.action === "modify"
              ? "Modifier l'échéancier"
              : "Annuler l'échéancier"
          }
          size="sm"
        >
          <form onSubmit={submit} className={styles.manager}>
            <p className={styles.hint}>
              {editing.plan.studentName} · {editing.plan.feeLabel}.{" "}
              {editing.action === "modify"
                ? "La nouvelle révision porte sur le reste dû exact ; l'ancienne reste dans l'historique."
                : "Les versements en attente sont annulés ; l'obligation retombe sur le frais, sans sanction."}
            </p>
            {editing.action === "modify" ? (
              <>
                <label className={styles.field}>
                  Nombre de versements
                  <input
                    className={styles.input}
                    type="number"
                    name="count"
                    min={1}
                    max={24}
                    required
                    defaultValue={editing.plan.entries.length}
                  />
                </label>
                <label className={styles.field}>
                  Première échéance
                  <input
                    className={styles.input}
                    type="date"
                    name="first_due_date"
                    required
                    defaultValue={editing.plan.entries[0].due_date}
                  />
                </label>
                <label className={styles.field}>
                  Intervalle (jours)
                  <input
                    className={styles.input}
                    type="number"
                    name="interval_days"
                    min={1}
                    max={366}
                    required
                    defaultValue={30}
                  />
                </label>
              </>
            ) : null}
            <label className={styles.field}>
              Motif (obligatoire, conservé dans l&apos;historique)
              <input className={styles.input} name="reason" maxLength={500} required />
            </label>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.buttonSecondary}
                onClick={() => setEditing(null)}
              >
                Retour
              </button>
              <button type="submit" className={styles.button} disabled={busy}>
                {busy
                  ? "Enregistrement…"
                  : editing.action === "modify"
                    ? "Créer la nouvelle révision"
                    : "Annuler le plan"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </section>
  );
}
