/**
 * Sous-vues Comptabilité (disposition 2, tranche 5) : définitions
 * pures partagées par la page serveur (vue initiale depuis l'URL),
 * la démo et le composant segmenté.
 */
export type AccountingViewId =
  | "synthese"
  | "operations"
  | "a-traiter"
  | "rapport"
  | "frais";

export const ACCOUNTING_VIEWS: readonly {
  id: AccountingViewId;
  label: string;
}[] = [
  { id: "synthese", label: "Synthèse" },
  { id: "operations", label: "Opérations" },
  { id: "a-traiter", label: "À traiter" },
  { id: "rapport", label: "Rapport" },
  { id: "frais", label: "Frais et aides" },
];

export function isAccountingViewId(
  value: string | null | undefined
): value is AccountingViewId {
  return ACCOUNTING_VIEWS.some((view) => view.id === value);
}
