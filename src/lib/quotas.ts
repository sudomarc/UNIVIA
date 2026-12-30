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
  storage_gb:
    "tailles enregistrées des pièces du tenant (bourses + candidatures)",
  scans: "présences source=scan du tenant sur la période",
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

/**
 * Mesures serveur stockage/scans (#211), sources définies :
 * - stockage : somme des tailles enregistrées des pièces du tenant
 *   (justificatifs de bourse + pièces de candidature), convertie en Go.
 *   Les photos sans taille enregistrée ne sont pas estimées.
 * - scans : présences `source = 'scan'` du tenant sur la période.
 * Aucune valeur déclarée par le tenant n'entre dans ces mesures.
 */
export function storageGbFromBytes(bytes: number): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  return Math.round((bytes / 1_000_000_000) * 1000) / 1000;
}

export type QuotaAlert = {
  metric: QuotaMetric;
  state: "warning" | "exceeded";
  percent: number | null;
  /** Jamais de blocage sans politique commerciale validée (Patrick). */
  action: "warn" | "block";
  dedupe_key: string;
};

/** Alertes à émettre pour une période : warning/exceeded uniquement. */
export function quotaAlerts(
  evaluations: readonly QuotaEvaluation[],
  period: string
): QuotaAlert[] {
  return evaluations
    .filter(
      (evaluation): evaluation is QuotaEvaluation & { state: "warning" | "exceeded" } =>
        evaluation.state === "warning" || evaluation.state === "exceeded"
    )
    .map((evaluation) => ({
      metric: evaluation.metric,
      state: evaluation.state,
      percent: evaluation.percent,
      action: evaluation.action === "block" ? "block" : "warn",
      dedupe_key: `quota:${evaluation.metric}:${period}:${evaluation.state}`,
    }));
}
