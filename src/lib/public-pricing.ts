/**
 * Offre publique UNIVIA (#592, #595).
 *
 * Le prix de la licence annuelle est celui décidé par Patrick le
 * 2026-12-23 et confirmé définitif pour le pilote le 2026-12-30 (#208) :
 * 2 000 000 GNF par an et par école.
 * Il reste séparé de `PLANS_CATALOG` (#208), dont les prix mensuels et
 * annuels ne sont pas encore validés commercialement (`null`).
 */

export const ANNUAL_LICENSE_CURRENCY = "GNF" as const;
export const ANNUAL_LICENSE_PRICE_GNF = 2_000_000 as const;
export const ANNUAL_LICENSE_PERIOD = "an" as const;
export const ANNUAL_LICENSE_DECIDED_ON = "2026-12-23" as const;
/** Confirmation « définitif pilote » par Patrick, 2026-12-30 (#208). */
export const ANNUAL_LICENSE_CONFIRMED_ON = "2026-12-30" as const;
export const ANNUAL_LICENSE_STATUS = "definitif_pilote" as const;
export const ANNUAL_LICENSE_DECIDED_BY = "Patrick" as const;
export const ANNUAL_LICENSE_PROVISIONAL = false as const;

export const ANNUAL_LICENSE = {
  code: "licence_annuelle_local_first",
  label: "Licence annuelle UNIVIA",
  price_gnf: ANNUAL_LICENSE_PRICE_GNF,
  currency: ANNUAL_LICENSE_CURRENCY,
  period: ANNUAL_LICENSE_PERIOD,
  schools_per_license: 1,
  workstations: "illimités dans l'établissement",
  provisional: ANNUAL_LICENSE_PROVISIONAL,
  status: ANNUAL_LICENSE_STATUS,
  decided_by: ANNUAL_LICENSE_DECIDED_BY,
  decided_on: ANNUAL_LICENSE_DECIDED_ON,
  confirmed_on: ANNUAL_LICENSE_CONFIRMED_ON,
  includes: [
    "Application Windows et serveur local dans l'établissement",
    "Postes illimités dans l'établissement sur le réseau local",
    "Synchronisation cloud quotidienne incluse",
    "Sauvegarde cloud incluse",
    "30 jours de grâce après expiration, puis lecture seule",
    "Les données de l'école ne sont jamais bloquées ni supprimées",
  ],
} as const;

export function formatGnfAmount(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "—";
  const rounded = Math.round(value);
  const formatted = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 })
    .format(rounded)
    .replace(/[\u00a0\u202f]/g, " ");
  return `${formatted} ${ANNUAL_LICENSE_CURRENCY}`;
}

export function annualLicensePriceLabel(): string {
  return `${formatGnfAmount(ANNUAL_LICENSE.price_gnf)} / ${ANNUAL_LICENSE.period}`;
}

/** Prix de référence à afficher sur la page publique et dans l'onboarding. */
export function publicPricingSummary() {
  return {
    price_gnf: ANNUAL_LICENSE.price_gnf,
    currency: ANNUAL_LICENSE.currency,
    period: ANNUAL_LICENSE.period,
    label: annualLicensePriceLabel(),
    provisional: ANNUAL_LICENSE.provisional,
    status: ANNUAL_LICENSE.status,
    includes: ANNUAL_LICENSE.includes,
  };
}
