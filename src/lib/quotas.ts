/**
 * Quotas et consommation par établissement (#211).
 *
 * Mesures tenant-scoped calculées sur des sources définies côté
 * serveur — jamais déclarées par le tenant. Limites issues des
 * entitlements du plan (source unique), seuils d'alerte configurables.
 * Politique par défaut : avertir, ne jamais bloquer ni supprimer de
 * données sans politique commerciale validée.
 */

export type QuotaMetric = "users" | "students" | "storage_gb" | "scans";

export const QUOTA_SOURCES: Readonly<Record<QuotaMetric, string>> = {
  users: "school_memberships actives du tenant",
  students: "students non archivés du tenant",
  storage_gb: "school_usage mesuré par la plateforme",
  scans: "présences scannées sur la période du tenant",
};

export type QuotaPolicy = {
  warn_percent: number;
  action: "warn" | "block";
  validated: boolean;
};

export const DEFAULT_QUOTA_POLICY: QuotaPolicy = {
  warn_percent: 80,
  action: "warn",
  validated: false,
};

export type QuotaEvaluation = {
  metric: QuotaMetric;
  usage: number | null;
  limit: number | null;
  percent: number | null;
  state: "ok" | "warning" | "exceeded" | "unknown";
  action: "none" | "warn" | "block";
};

export function evaluateQuota(
  metric: QuotaMetric,
  usage: number | null,
  limit: number | null,
  policy: QuotaPolicy = DEFAULT_QUOTA_POLICY
): QuotaEvaluation {
  if (usage === null || limit === null || limit <= 0) {
    return { metric, usage, limit, percent: null, state: "unknown", action: "none" };
  }
  const percent = Math.round((usage / limit) * 100);
  if (usage > limit) {
    return {
      metric,
      usage,
      limit,
      percent,
      state: "exceeded",
      // Blocage seulement si la politique commerciale est validée ;
      // sinon avertissement, jamais de perte de données.
      action: policy.action === "block" && policy.validated ? "block" : "warn",
    };
  }
  if (percent >= policy.warn_percent) {
    return { metric, usage, limit, percent, state: "warning", action: "warn" };
  }
  return { metric, usage, limit, percent, state: "ok", action: "none" };
}

/** Clé de période mensuelle : le renouvellement repart de zéro. */
export function quotaPeriodKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

export function isQuotaPeriodKey(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}
