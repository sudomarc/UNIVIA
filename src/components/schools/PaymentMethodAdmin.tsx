"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "@/components/dashboard/Management.module.css";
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
      <article className={styles.panel} aria-label="Moyens de paiement">
        <h2 className={styles.panelTitle}>Moyens de paiement</h2>
        <p role="alert" className={styles.error}>
          Accès refusé : les moyens de paiement sont réservés à la Direction,
          à l&apos;administration et à la comptabilité.
        </p>
      </article>
    );
  }

  async function toggle(method: PaymentMethod) {
    if (busyId || !canManage) return;
    setBusyId(method.id);
    setError("");
    setNotice("");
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
            ? `${result.payment_method.name} réactivé : de nouveaux paiements peuvent l'utiliser.`
            : `${result.payment_method.name} désactivé : l'historique est préservé, tout nouveau paiement avec ce moyen sera refusé.`
      );
      await load();
    } catch (cause) {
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
    <article className={styles.panel} aria-label="Moyens de paiement">
      <div className={styles.pagination}>
        <div>
          <h2 className={styles.panelTitle}>Moyens de paiement</h2>
          <p className={styles.hint}>
            {canManage
              ? "Désactiver un moyen préserve tout l'historique ; seuls les nouveaux paiements avec ce moyen sont refusés."
              : "Lecture seule : l'activation des moyens est réservée à la Direction et à l'administration."}
          </p>
        </div>
        <button
          type="button"
          className={styles.buttonSecondary}
          onClick={() => void load()}
          disabled={loading}
        >
          Actualiser
        </button>
      </div>

      {notDeployed ? (
        <p role="status" className={styles.hint}>
          Fonctionnalité non déployée : les moyens de paiement ne sont pas
          encore disponibles sur cet environnement.
        </p>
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
      {loading ? <p className={styles.hint}>Chargement des moyens de paiement…</p> : null}

      {!loading && !notDeployed ? (
        <div className={styles.tableWrap} style={{ marginTop: 14 }}>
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
              {methods.map((method) => (
                <tr key={method.id}>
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
                      <button
                        type="button"
                        className={
                          method.is_active ? styles.buttonDanger : styles.button
                        }
                        disabled={busyId !== null}
                        onClick={() => void toggle(method)}
                      >
                        {busyId === method.id
                          ? "Traitement…"
                          : method.is_active
                            ? "Désactiver"
                            : "Réactiver"}
                      </button>
                    ) : (
                      <span className={styles.muted}>Direction uniquement</span>
                    )}
                  </td>
                </tr>
              ))}
              {!methods.length ? (
                <tr>
                  <td colSpan={4} className={styles.empty}>
                    Aucun moyen de paiement configuré pour cet établissement.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}
    </article>
  );
}
