"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";
import {
  canManagePaymentMethods,
  canReadPaymentMethods,
  paymentMethodErrorLabel,
} from "@/lib/payment-method";

/**
 * Moyens de paiement de l'établissement (#313).
 *
 * Direction/admin activent/désactivent ; la comptabilité lit. Désactiver
 * ne supprime rien : les paiements existants gardent moyen, référence et
 * preuve, et tout nouveau paiement sur un moyen désactivé est refusé côté
 * serveur/base. Aucun prestataire marchand n'est intégré.
 */

type PaymentMethod = {
  id: string;
  name: string;
  type: string;
  is_active: boolean;
  updated_at: string | null;
};

const TYPE_LABEL: Record<string, string> = {
  cash: "Espèces",
  bank_transfer: "Virement bancaire",
  mobile_money: "Mobile Money",
  card: "Carte",
  check: "Chèque",
  other: "Autre",
};

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    const error = new Error(paymentMethodErrorLabel(body.error ?? "erreur")) as Error & {
      code?: string;
      status?: number;
    };
    error.code = body.error;
    error.status = response.status;
    throw error;
  }
  return body as T;
}

export default function PaymentMethodAdmin({
  slug,
  role,
}: {
  slug: string;
  role: string;
}) {
  const base = `/api/schools/${encodeURIComponent(slug)}/accounting/payment-methods`;
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [notDeployed, setNotDeployed] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const canManage = canManagePaymentMethods(role);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await readJson<{ payment_methods: PaymentMethod[] }>(
        await fetch(base, { credentials: "same-origin", cache: "no-store" })
      );
      setMethods(result.payment_methods);
      setNotDeployed(false);
      setPermissionDenied(false);
    } catch (cause) {
      const code = (cause as { code?: string }).code;
      const status = (cause as { status?: number }).status;
      if (code === "fonctionnalite_non_deployee" || status === 503) {
        setNotDeployed(true);
      }
      if (status === 403) setPermissionDenied(true);
      setError(
        cause instanceof Error ? cause.message : "Moyens de paiement indisponibles."
      );
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  if (!canReadPaymentMethods(role)) {
    return (
      <section className={styles.manager} aria-label="Moyens de paiement">
        <div className={styles.pageHeader}><div className={styles.pageIntro}><h2 className={styles.title}>Paiements</h2></div></div>
        <p role="alert" className={styles.error}>Accès réservé à la Direction, à l&apos;administration et à la comptabilité.</p>
      </section>
    );
  }

  async function toggle(method: PaymentMethod) {
    if (busyId || !canManage) return;
    setBusyId(method.id);
    setError("");
    setNotice("");
    const snapshot = methods;
    setMethods((current) => current.map((entry) => entry.id === method.id ? { ...entry, is_active: !entry.is_active } : entry));
    try {
      const result = await readJson<{
        payment_method: PaymentMethod;
        unchanged: boolean;
      }>(
        await fetch(`${base}/${encodeURIComponent(method.id)}`, {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ is_active: !method.is_active }),
        })
      );
      setNotice(
        result.unchanged
          ? "Aucun changement : cet état était déjà atteint."
          : result.payment_method.is_active
            ? `${result.payment_method.name} réactivé.`
            : `${result.payment_method.name} désactivé.`
      );
    } catch (cause) {
      setMethods(snapshot);
      const code = (cause as { code?: string }).code;
      const status = (cause as { status?: number }).status;
      if (code === "fonctionnalite_non_deployee" || status === 503) {
        setNotDeployed(true);
      }
      if (status === 403) setPermissionDenied(true);
      setError(
        cause instanceof Error ? cause.message : "Bascule du moyen impossible."
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className={styles.manager} aria-label="Moyens de paiement">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Paiements</h2>
          <p className={styles.lead}>{methods.filter((method) => method.is_active).length} moyen{methods.filter((method) => method.is_active).length > 1 ? "s" : ""} actif{methods.filter((method) => method.is_active).length > 1 ? "s" : ""} · l’historique est préservé</p>
        </div>
        <div className={styles.headerActions}>
          <ActionMenu label="Plus d'actions" items={[{ label: "Actualiser", disabled: loading, onSelect: () => void load() }]} />
        </div>
      </div>
      {notDeployed ? (
        <div className={styles.panel}><EmptyState title="Fonctionnalité non déployée" description="Les moyens de paiement ne sont pas encore activés." /></div>
      ) : null}
      {permissionDenied ? (
        <p role="alert" className={styles.error}>
          Accès refusé : votre rôle ne permet pas cette action sur les moyens
          de paiement.
        </p>
      ) : null}
      {error && !notDeployed && !permissionDenied ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className={styles.success}>
          {notice}
        </p>
      ) : null}
      {loading ? <div className={styles.panel}><div className={styles.skeletonList} aria-hidden="true"><div className={styles.skeletonRow}><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div></div></div> : null}

      {!loading && !notDeployed ? (
        <div className={styles.panel}><div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Moyen</th>
                <th>Type</th>
                <th>État</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {methods.map((method, index) => (
                <tr key={method.id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                  <td>
                    <strong>{method.name}</strong>
                  </td>
                  <td>{TYPE_LABEL[method.type] ?? method.type}</td>
                  <td>
                    <span
                      className={
                        method.is_active ? styles.statusSuccess : styles.statusDanger
                      }
                    >
                      {method.is_active ? "Actif" : "Désactivé"}
                    </span>
                  </td>
                  <td>
                    {canManage ? (
                      <ActionMenu
                        label={"Actions : " + method.name}
                        items={[{ label: method.is_active ? "Désactiver" : "Réactiver", danger: method.is_active, disabled: busyId !== null, onSelect: () => void toggle(method) }]}
                      />
                    ) : (
                      <span className={styles.muted}>Lecture seule</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!methods.length ? <EmptyState title="Aucun moyen de paiement configuré" /> : null}
        </div>
      ) : null}
    </section>
  );
}
