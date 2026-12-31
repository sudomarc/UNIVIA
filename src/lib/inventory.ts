/**
 * Inventaire, équipements, laboratoires et maintenance (#441).
 *
 * Module optionnel dormant : activé seulement après validation du
 * vocabulaire, des responsabilités et du niveau de comptabilité
 * d'immobilisations attendu. Chaque équipement a un identifiant stable
 * (numéro d'inventaire unique par établissement) et un historique non
 * destructif. Ne prétend pas remplacer une comptabilité
 * d'immobilisations réglementaire sans périmètre validé.
 */

export type InventorySettings = {
  enabled: boolean;
  validated_need_reference: string | null;
  /** Périmètre comptable validé ; null = suivi matériel seulement. */
  accounting_scope_reference: string | null;
};

/** Les opérations d'inventaire sont interdites tant que le module du tenant est dormant. */
export function inventoryModuleOperational(
  settings: Pick<InventorySettings, "enabled"> | null | undefined
): boolean {
  return settings?.enabled === true;
}

export function validateInventoryActivation(
  settings: InventorySettings
): { ok: true } | { ok: false; error: string } {
  if (settings.enabled && !(settings.validated_need_reference ?? "").trim()) {
    return { ok: false, error: "besoin_inventaire_non_valide" };
  }
  return { ok: true };
}

/**
 * Valeurs d'immobilisation publiables seulement si le périmètre
 * comptable réglementaire a été validé ; sinon suivi matériel seul.
 */
export function canPublishAssetValues(settings: InventorySettings): boolean {
  return (
    settings.enabled &&
    Boolean((settings.accounting_scope_reference ?? "").trim())
  );
}

export type AssetStatus =
  | "in_service"
  | "in_stock"
  | "in_maintenance"
  | "out_of_service"
  | "disposed";

const ASSET_TRANSITIONS: Record<AssetStatus, readonly AssetStatus[]> = {
  in_stock: ["in_service", "in_maintenance", "disposed"],
  in_service: ["in_stock", "in_maintenance", "out_of_service", "disposed"],
  in_maintenance: ["in_service", "in_stock", "out_of_service", "disposed"],
  out_of_service: ["in_maintenance", "disposed"],
  // Mise au rebut terminale : l'historique est conservé, jamais réécrit.
  disposed: [],
};

export function canTransitionAsset(
  from: AssetStatus,
  to: AssetStatus
): boolean {
  return ASSET_TRANSITIONS[from].includes(to);
}

/** Mise au rebut et sortie de service exigent un motif tracé. */
export function assetTransitionNeedsReason(to: AssetStatus): boolean {
  return to === "disposed" || to === "out_of_service";
}

export type AssetReservation = {
  asset_id: string;
  starts_at: string;
  ends_at: string;
  status: "active" | "cancelled" | "completed";
};

/**
 * Réservations de ressources (laboratoires, équipements) : aucun
 * chevauchement actif sur le même équipement. Intervalles adjacents
 * acceptés.
 */
export function reservationConflicts(
  existing: readonly AssetReservation[],
  candidate: { asset_id: string; starts_at: string; ends_at: string }
): boolean {
  const start = Date.parse(candidate.starts_at);
  const end = Date.parse(candidate.ends_at);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return true;
  return existing.some((r) => {
    if (r.asset_id !== candidate.asset_id || r.status !== "active") {
      return false;
    }
    const rStart = Date.parse(r.starts_at);
    const rEnd = Date.parse(r.ends_at);
    return start < rEnd && rStart < end;
  });
}

export type WorkOrderStatus =
  | "open"
  | "in_progress"
  | "waiting_parts"
  | "done"
  | "cancelled";

const WORK_ORDER_TRANSITIONS: Record<
  WorkOrderStatus,
  readonly WorkOrderStatus[]
> = {
  open: ["in_progress", "cancelled"],
  in_progress: ["waiting_parts", "done", "cancelled"],
  waiting_parts: ["in_progress", "cancelled"],
  done: [],
  cancelled: [],
};

export function canTransitionWorkOrder(
  from: WorkOrderStatus,
  to: WorkOrderStatus
): boolean {
  return WORK_ORDER_TRANSITIONS[from].includes(to);
}

/** Accès limité aux responsables autorisés du tenant. */
export function canManageInventory(role: string): boolean {
  return ["director", "admin", "registrar"].includes(role);
}

/**
 * Rapprochement du rapport d'inventaire avec le registre source :
 * comptage par état, total, et écart explicite si un total attendu
 * (registre externe) est fourni. Aucun chiffre inventé.
 */
export function inventoryReconciliation(
  assets: readonly { status: AssetStatus }[],
  expectedTotal: number | null
): {
  total: number;
  byStatus: Record<AssetStatus, number>;
  discrepancy: number | null;
} {
  const byStatus: Record<AssetStatus, number> = {
    in_service: 0,
    in_stock: 0,
    in_maintenance: 0,
    out_of_service: 0,
    disposed: 0,
  };
  for (const asset of assets) byStatus[asset.status] += 1;
  return {
    total: assets.length,
    byStatus,
    discrepancy:
      expectedTotal === null ? null : assets.length - expectedTotal,
  };
}

/** Échéances de maintenance préventive dépassées, sans alerte inventée. */
export function overdueMaintenance<T extends { due_at: string; status: string }>(
  plans: readonly T[],
  now: string
): T[] {
  return plans.filter(
    (p) => p.status === "scheduled" && p.due_at < now
  );
}
