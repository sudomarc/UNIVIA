/**
 * Catalogue commercial : plans, modules, dépendances, entitlements (#208).
 *
 * Quatre notions distinctes : le plan (offre), le module (fonction),
 * la dépendance technique entre modules, et l'entitlement résolu pour
 * un tenant. Prix, taxes, devise et cycles sont configurables ; un
 * prix null signifie « non décidé » et le plan n'est pas vendable.
 * Un changement de plan ne modifie jamais les rôles des utilisateurs.
 */

import type { ModuleCode } from "./entitlements-catalog.ts";

export const MODULE_DEPENDENCIES: Readonly<
  Record<ModuleCode, readonly ModuleCode[]>
> = {
  core: [],
  academic: ["core"],
  academic_advanced: ["core", "academic"],
  finance: ["core"],
  admin: ["core"],
  communication: ["core"],
  admissions: ["core"],
};

/** Fermeture transitive des dépendances d'un ensemble de modules. */
export function withDependencies(
  modules: readonly ModuleCode[]
): ModuleCode[] {
  const resolved = new Set<ModuleCode>();
  const visit = (code: ModuleCode) => {
    if (resolved.has(code)) return;
    resolved.add(code);
    for (const dependency of MODULE_DEPENDENCIES[code]) visit(dependency);
  };
  for (const code of modules) visit(code);
  return [...resolved];
}

export type MatrixValidation =
  | { ok: true }
  | { ok: false; missing: Array<{ module: ModuleCode; dependency: ModuleCode }> };

/** Une matrice est valide si chaque module inclus a ses dépendances. */
export function validatePlanMatrix(
  modules: readonly ModuleCode[]
): MatrixValidation {
  const included = new Set(modules);
  const missing: Array<{ module: ModuleCode; dependency: ModuleCode }> = [];
  for (const code of modules) {
    for (const dependency of withDependencies([code])) {
      if (dependency !== code && !included.has(dependency)) {
        missing.push({ module: code, dependency });
      }
    }
  }
  return missing.length === 0 ? { ok: true } : { ok: false, missing };
}

export type PlanPricing = {
  price_monthly: number | null;
  price_yearly: number | null;
  currency_code: string | null;
  tax_rate_bps: number | null;
  billing_cycles: readonly string[];
  matrix_validated_at: string | null;
};

/**
 * Vendable seulement si prix, devise, cycle et matrice validée par le
 * propriétaire produit existent. Aucun prix n'est inventé ici.
 */
export function isPlanSellable(plan: PlanPricing): boolean {
  const hasPrice =
    (plan.price_monthly !== null && plan.billing_cycles.includes("monthly")) ||
    (plan.price_yearly !== null && plan.billing_cycles.includes("yearly"));
  return (
    hasPrice &&
    plan.currency_code !== null &&
    /^[A-Z]{3}$/.test(plan.currency_code) &&
    plan.matrix_validated_at !== null
  );
}

/**
 * Changement de plan : seuls les entitlements du tenant changent.
 * Les rôles des utilisateurs sont rendus inchangés, par construction.
 */
export function applyPlanChange<T extends { role: string }>(input: {
  planModules: readonly ModuleCode[];
  members: readonly T[];
}): { entitlementModules: ModuleCode[]; members: readonly T[] } {
  return {
    entitlementModules: withDependencies(input.planModules),
    members: input.members,
  };
}
