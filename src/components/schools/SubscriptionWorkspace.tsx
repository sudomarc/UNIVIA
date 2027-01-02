"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { EmptyState } from "@/components/ui/EmptyState";
import { CountUp } from "@/components/ui/motion";
import { ActionMenu } from "@/components/ui/ActionMenu";

type Plan = {
  code: string; name: string; description: string | null;
  price_monthly_gnf: number | null; price_yearly_gnf: number | null;
  max_users_per_school: number; max_students_per_school: number; max_storage_gb: number;
};
type Subscription = {
  id: string;
  billing_cycle: "monthly" | "yearly";
  status: string;
  current_period_start: string;
  current_period_end: string;
  cancelled_at: string | null;
  trial_end: string | null;
  billing_email: string | null;
  billing_name: string | null;
  billing_address: string | null;
  last_payment_at: string | null;
  last_payment_amount_gnf: number | null;
  plans: Plan | null;
};
type Invoice = {
  id: string;
  invoice_number: string;
  amount_gnf: number;
  status: string;
  issue_date: string;
  due_date: string;
  paid_at: string | null;
};
type Usage = {
  id: string;
  module_code: string;
  metric_name: string;
  value: number;
  period_start: string;
  period_end: string;
  recorded_at: string;
};
type Quotas = { max_users: number; max_students: number; max_storage_gb: number };

type SubscriptionResponse = {
  subscription: Subscription | null;
  entitlements: {
    subscription_status: string | null;
    active_modules: string[];
    max_users: number;
    max_students: number;
    max_storage_gb: number;
    can_use_module_academic: boolean;
    can_use_module_finance: boolean;
    can_use_module_admin: boolean;
    can_use_module_communication: boolean;
  } | null;
  invoices: Invoice[];
};
type UsageResponse = { period: string; usage: Usage[]; quotas: Quotas | null };

const STATUS: Record<string, string> = {
  active: "Actif",
  trialing: "Période d'essai",
  past_due: "Paiement en retard",
  cancelled: "Résilié",
  suspended: "Suspendu",
  draft: "Brouillon",
  sent: "Émise",
  paid: "Payée",
  overdue: "En retard",
  refunded: "Remboursée",
};

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (body as { error?: string }).error ?? "erreur";
    const labels: Record<string, string> = {
      permission_facturation_requise: "Votre rôle ne permet pas de consulter l'abonnement.",
      abonnement_indisponible: "L'abonnement est indisponible.",
      entitlements_indisponibles: "Les droits et quotas sont indisponibles.",
      factures_indisponibles: "Les factures sont indisponibles.",
      usage_indisponible: "L'usage de la plateforme est indisponible.",
    };
    throw new Error(labels[code] ?? "Impossible de charger les données d'abonnement.");
  }
  return body as T;
}

function money(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
}

function dateLabel(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Africa/Conakry" }).format(date);
}

export default function SubscriptionWorkspace({ slug, embedded = false }: { slug: string; embedded?: boolean }) {
  const base = `/api/schools/${encodeURIComponent(slug)}`;
  const [data, setData] = useState<SubscriptionResponse | null>(null);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [subscriptionResult, usageResult] = await Promise.all([
        readJson<SubscriptionResponse>(
          await fetch(base + "/subscription", { credentials: "same-origin", cache: "no-store" })
        ),
        readJson<UsageResponse>(
          await fetch(base + "/subscription/usage", { credentials: "same-origin", cache: "no-store" })
        ),
      ]);
      setData(subscriptionResult);
      setUsage(usageResult);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de charger l'abonnement.");
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const subscription = data?.subscription ?? null;
  const plan = subscription?.plans ?? null;
  const entitlements = data?.entitlements ?? null;
  const quotaRows = [
    { label: "Utilisateurs", max: usage?.quotas?.max_users ?? entitlements?.max_users ?? plan?.max_users_per_school ?? null, actual: usage?.usage.find((item) => item.metric_name === "users")?.value ?? null },
    { label: "Étudiants", max: usage?.quotas?.max_students ?? entitlements?.max_students ?? plan?.max_students_per_school ?? null, actual: usage?.usage.find((item) => item.metric_name === "students")?.value ?? null },
    { label: "Stockage", max: usage?.quotas?.max_storage_gb ?? entitlements?.max_storage_gb ?? plan?.max_storage_gb ?? null, actual: usage?.usage.find((item) => item.metric_name === "storage_gb")?.value ?? null },
  ];
  const activeModules = entitlements?.active_modules ?? [];
  const MODULE_LABELS: Record<string, string> = {
    core: "Socle (établissement, utilisateurs)",
    academic: "Scolarité (classes, notes, présence)",
    academic_advanced: "Scolarité avancée",
    finance: "Finances (frais, paiements)",
    communication: "Communication (annonces, notifications)",
    admissions: "Admissions",
    admin: "Administration",
    sync: "Synchronisation et sauvegarde",
  };

  return (
    <section className={styles.manager} aria-label="Abonnement de l'établissement">
      <div className={styles.pageHeader}>
        {embedded ? <div className={styles.pageIntro}><p className={styles.lead}>Formule en lecture seule.</p></div> : <div className={styles.pageIntro}><h2 className={styles.title}>Abonnement</h2></div>}
        <div className={styles.headerActions}>
          <ActionMenu label="Plus d'actions" items={[{ label: "Actualiser", disabled: loading, onSelect: () => void load() }]} />
        </div>
      </div>
      {error ? (
        <div className={styles.noticeRow}>
          <p role="alert" className={styles.error}>{error}</p>
          <button type="button" className={styles.buttonSecondary} disabled={loading} onClick={() => void load()}>Réessayer</button>
        </div>
      ) : null}
      {loading ? (
        <div className={styles.metrics} aria-hidden="true">
          {[0, 1, 2].map((row) => (
            <div key={row} className={styles.metric}><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
          ))}
        </div>
      ) : null}

      {!loading && !error && !subscription ? (
        <article className={styles.panel}>
          <EmptyState title="Aucun abonnement" description="Votre formule est activée par l’équipe Carbone. Contactez-la pour l’activer ou la changer." />
        </article>
      ) : null}

      {!loading && subscription ? (
        <>
          <article className={styles.panel}>
            <div className={styles.panelHeader}>
              <div>
                <p className={styles.eyebrow}>Forfait actuel</p>
                <h2 className={styles.panelTitle}>{plan?.name ?? "Forfait non renseigné"}</h2>
                {plan?.description ? <p className={styles.panelHint}>{plan.description}</p> : null}
              </div>
              <span className={subscription.status === "active" ? styles.statusActive : styles.statusSuspended}>{STATUS[subscription.status] ?? subscription.status}</span>
            </div>
            <div className={styles.panelBody}>
              <div className={styles.editorGrid}>
                <div><span className={styles.muted}>Cycle de facturation</span><strong className={styles.primaryText}>{subscription.billing_cycle === "yearly" ? "Annuel" : "Mensuel"}</strong></div>
                <div><span className={styles.muted}>Début de période</span><strong className={styles.primaryText}>{dateLabel(subscription.current_period_start)}</strong></div>
                <div><span className={styles.muted}>Fin de période</span><strong className={styles.primaryText}>{dateLabel(subscription.current_period_end)}</strong></div>
                <div><span className={styles.muted}>Période d&apos;essai jusqu&apos;au</span><strong className={styles.primaryText}>{dateLabel(subscription.trial_end)}</strong></div>
                <div><span className={styles.muted}>Dernier paiement</span><strong className={styles.primaryText}>{dateLabel(subscription.last_payment_at)}</strong></div>
                <div><span className={styles.muted}>Dernier montant payé</span><strong className={styles.primaryText}>{subscription.last_payment_amount_gnf == null ? "—" : money(subscription.last_payment_amount_gnf)}</strong></div>
              </div>
            </div>
            <p className={styles.panelHint}>Formule en lecture seule : seul l’administrateur de la plateforme peut la changer, depuis le tableau de bord Carbone. Pour un changement, contactez l’équipe Carbone.</p>
          </article>

          <section className={styles.panel}>
            <div className={styles.panelHeader}>
              <div><h2 className={styles.panelTitle}>Quotas</h2>{usage?.period ? <p className={styles.panelHint}>{usage.period}</p> : null}</div>
            </div>
            <div className={styles.panelBody}>
              <div className={styles.editorGrid}>
                {quotaRows.map((item, index) => (
                  <div key={item.label} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                    <span className={styles.muted}>{item.label}</span>
                    <strong className={styles.planQuotaValue}>{item.actual == null ? "—" : <CountUp value={item.actual} />}</strong>
                    <span className={styles.panelHint}>Limite : {item.max == null ? "—" : new Intl.NumberFormat("fr-FR").format(item.max)} {item.label === "Stockage" ? "Go" : ""}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className={styles.panel}>
            <div className={styles.panelHeader}>
              <div><h2 className={styles.panelTitle}>Fonctionnalités incluses</h2></div>
              <span className={styles.muted}>{activeModules.length}</span>
            </div>
            <div className={styles.panelBody}>
              {activeModules.length ? (
                <div className={styles.moduleList}>
                  {activeModules.map((module, index) => <div className={`${styles.moduleRow} u-cascade-row`} style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties} key={module}><strong className={styles.primaryText}>{MODULE_LABELS[module] ?? module}</strong><span className={styles.statusActive}>Actif</span></div>)}
                </div>
              ) : <EmptyState title="Aucun module" />}
            </div>
          </section>

          <section className={styles.panel}>
            <div className={styles.panelHeader}>
              <div><h2 className={styles.panelTitle}>Factures</h2></div>
            </div>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>Référence</th><th>Émise le</th><th>Échéance</th><th>Montant</th><th>Statut</th></tr></thead>
                <tbody>
                  {(data?.invoices ?? []).map((invoice, index) => (
                    <tr key={invoice.id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                      <td><strong className={styles.primaryText}>{invoice.invoice_number}</strong></td>
                      <td>{dateLabel(invoice.issue_date)}</td>
                      <td>{dateLabel(invoice.due_date)}</td>
                      <td>{money(invoice.amount_gnf)}</td>
                      <td><span className={invoice.status === "paid" ? styles.statusActive : invoice.status === "overdue" ? styles.statusSuspended : styles.status}>{STATUS[invoice.status] ?? invoice.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!data?.invoices.length ? <EmptyState title="Aucune facture" /> : null}
          </section>
        </>
      ) : null}
    </section>
  );
}
