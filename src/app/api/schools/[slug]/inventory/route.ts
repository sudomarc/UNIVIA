import { type NextRequest } from "next/server";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  assetTransitionNeedsReason,
  canManageInventory,
  canTransitionAsset,
  inventoryReconciliation,
  inventoryModuleOperational,
  reservationConflicts,
  validateInventoryActivation,
  type AssetStatus,
} from "@/lib/inventory";

type Context = { params: Promise<{ slug: string }> };

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

const ASSET_STATUSES: readonly AssetStatus[] = [
  "in_service",
  "in_stock",
  "in_maintenance",
  "out_of_service",
  "disposed",
];
const OPERATION_KINDS = new Set([
  "asset",
  "transition",
  "transfer",
  "reservation",
  "work_order",
]);

/**
 * GET /api/schools/[slug]/inventory — réglage (désactivé par défaut),
 * parc du tenant et rapprochement par état (#441). Repli 503 avant
 * migration 20261227000031.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_read",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  try {
    const admin = createSupabaseAdmin();
    const [settings, assets] = await Promise.all([
      admin
        .from("inventory_settings")
        .select("school_id,enabled,validated_need_reference,accounting_scope_reference")
        .eq("school_id", access.school.id)
        .maybeSingle(),
      admin
        .from("inventory_assets")
        .select(
          "id,inventory_number,category,name,supplier,warranty_until,location,responsible_user_id,status,commissioned_on"
        )
        .eq("school_id", access.school.id)
        .order("inventory_number")
        .limit(1000),
    ]);
    const error = settings.error ?? assets.error;
    if (error) {
      const missing = isMissingTable(error.code);
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "inventaire_indisponible" },
        { status: missing ? 503 : 500 }
      );
    }
    const enabled = settings.data?.enabled ?? false;
    const visibleAssets = enabled ? (assets.data ?? []) : [];
    return tenantJson(access, {
      settings: settings.data ?? {
        school_id: access.school.id,
        enabled: false,
        validated_need_reference: null,
        accounting_scope_reference: null,
      },
      assets: visibleAssets,
      reconciliation: inventoryReconciliation(
        visibleAssets.map((a) => ({ status: a.status as AssetStatus })),
        null
      ),
    });
  } catch {
    return tenantJson(access, { error: "inventaire_indisponible" }, { status: 500 });
  }
}

/**
 * POST — réglage, équipement, transition d'état, transfert de
 * responsable, réservation sans chevauchement, ordre de travail.
 * Responsables autorisés du tenant uniquement.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_write",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!canManageInventory(access.role)) {
    return tenantJson(access, { error: "role_non_habilite" }, { status: 403 });
  }

  const rl = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:inventory",
  });
  if (!rl.allowed) {
    return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  }

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  try {
    const admin = createSupabaseAdmin();

    if (body.kind === "settings") {
      if (!["director", "admin"].includes(access.role)) {
        return tenantJson(access, { error: "direction_uniquement" }, { status: 403 });
      }
      const enabled = body.enabled === true;
      const reference =
        typeof body.validated_need_reference === "string"
          ? body.validated_need_reference
          : null;
      const accountingScope =
        typeof body.accounting_scope_reference === "string"
          ? body.accounting_scope_reference
          : null;
      const validated = validateInventoryActivation({
        enabled,
        validated_need_reference: reference,
        accounting_scope_reference: accountingScope,
      });
      if (!validated.ok) {
        return tenantJson(access, { error: validated.error }, { status: 400 });
      }
      const { data, error } = await admin
        .from("inventory_settings")
        .upsert(
          {
            school_id: access.school.id,
            enabled,
            validated_need_reference: reference,
            accounting_scope_reference: accountingScope,
            updated_by: access.userId,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "school_id" }
        )
        .select("school_id,enabled,validated_need_reference,accounting_scope_reference")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "reglage_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      return tenantJson(access, { settings: data });
    }

    if (typeof body.kind === "string" && OPERATION_KINDS.has(body.kind)) {
      const { data: operationalSettings, error: settingsError } = await admin
        .from("inventory_settings")
        .select("enabled")
        .eq("school_id", access.school.id)
        .maybeSingle();
      if (settingsError) {
        const missing = isMissingTable(settingsError.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "inventaire_indisponible" },
          { status: missing ? 503 : 500 }
        );
      }
      if (!inventoryModuleOperational(operationalSettings)) {
        return tenantJson(access, { error: "inventaire_inactif" }, { status: 409 });
      }
    }

    if (body.kind === "asset") {
      const inventoryNumber =
        typeof body.inventory_number === "string"
          ? body.inventory_number.trim()
          : "";
      const category =
        typeof body.category === "string" ? body.category.trim() : "";
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (
        inventoryNumber.length < 3 ||
        inventoryNumber.length > 80 ||
        category.length < 1 ||
        category.length > 120 ||
        name.length < 1 ||
        name.length > 300
      ) {
        return tenantJson(access, { error: "equipement_invalide" }, { status: 400 });
      }
      const { data, error } = await admin
        .from("inventory_assets")
        .insert({
          school_id: access.school.id,
          inventory_number: inventoryNumber,
          category,
          name,
          supplier:
            typeof body.supplier === "string"
              ? body.supplier.slice(0, 200)
              : null,
          location:
            typeof body.location === "string"
              ? body.location.slice(0, 200)
              : null,
        })
        .select("id,inventory_number,category,name,status,location")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        const duplicate = error.code === "23505";
        return tenantJson(
          access,
          {
            error: missing
              ? "fonctionnalite_non_deployee"
              : duplicate
                ? "numero_inventaire_existant"
                : "creation_impossible",
          },
          { status: missing ? 503 : duplicate ? 409 : 500 }
        );
      }
      await admin.from("inventory_events").insert({
        school_id: access.school.id,
        asset_id: data.id,
        event_type: "registered",
        actor_user_id: access.userId,
      });
      return tenantJson(access, { asset: data }, { status: 201 });
    }

    if (body.kind === "transition" || body.kind === "transfer") {
      const assetId = typeof body.asset_id === "string" ? body.asset_id : "";
      if (!UUID_PATTERN.test(assetId)) {
        return tenantJson(access, { error: "equipement_invalide" }, { status: 400 });
      }
      const { data: asset, error: readError } = await admin
        .from("inventory_assets")
        .select("id,status,version,responsible_user_id,location")
        .eq("id", assetId)
        .eq("school_id", access.school.id)
        .maybeSingle();
      if (readError) {
        const missing = isMissingTable(readError.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "inventaire_indisponible" },
          { status: missing ? 503 : 500 }
        );
      }
      if (!asset) {
        return tenantJson(access, { error: "equipement_introuvable" }, { status: 404 });
      }

      if (body.kind === "transition") {
        const to = body.to_status;
        if (
          typeof to !== "string" ||
          !ASSET_STATUSES.includes(to as AssetStatus)
        ) {
          return tenantJson(access, { error: "etat_invalide" }, { status: 400 });
        }
        const target = to as AssetStatus;
        if (!canTransitionAsset(asset.status as AssetStatus, target)) {
          return tenantJson(access, { error: "transition_interdite" }, { status: 409 });
        }
        const reason = typeof body.reason === "string" ? body.reason.trim() : "";
        if (assetTransitionNeedsReason(target) && reason.length < 3) {
          return tenantJson(access, { error: "motif_requis" }, { status: 400 });
        }
        const { data: updated, error: updateError } = await admin
          .from("inventory_assets")
          .update({
            status: target,
            version: asset.version + 1,
            updated_at: new Date().toISOString(),
          })
          .eq("id", assetId)
          .eq("school_id", access.school.id)
          .eq("version", asset.version)
          .select("id,status")
          .maybeSingle();
        if (updateError || !updated) {
          return tenantJson(access, { error: "transition_concurrente" }, { status: 409 });
        }
        await admin.from("inventory_events").insert({
          school_id: access.school.id,
          asset_id: assetId,
          event_type: target === "disposed" ? "disposed" : "status_changed",
          actor_user_id: access.userId,
          detail: reason ? reason.slice(0, 500) : `${asset.status} -> ${target}`,
        });
        return tenantJson(access, { asset: updated });
      }

      // Transfert : nouveau responsable et/ou localisation, historisé.
      const responsibleUserId =
        typeof body.responsible_user_id === "string"
          ? body.responsible_user_id
          : null;
      if (responsibleUserId !== null && !UUID_PATTERN.test(responsibleUserId)) {
        return tenantJson(access, { error: "responsable_invalide" }, { status: 400 });
      }
      if (responsibleUserId) {
        const { data: member } = await admin
          .from("school_memberships")
          .select("user_id")
          .eq("school_id", access.school.id)
          .eq("user_id", responsibleUserId)
          .eq("status", "active")
          .maybeSingle();
        if (!member) {
          return tenantJson(access, { error: "responsable_hors_etablissement" }, { status: 403 });
        }
      }
      const location =
        typeof body.location === "string" ? body.location.slice(0, 200) : null;
      const { data: updated, error: updateError } = await admin
        .from("inventory_assets")
        .update({
          responsible_user_id: responsibleUserId ?? asset.responsible_user_id,
          location: location ?? asset.location,
          version: asset.version + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("id", assetId)
        .eq("school_id", access.school.id)
        .eq("version", asset.version)
        .select("id,responsible_user_id,location,status")
        .maybeSingle();
      if (updateError || !updated) {
        return tenantJson(access, { error: "transfert_concurrent" }, { status: 409 });
      }
      await admin.from("inventory_events").insert({
        school_id: access.school.id,
        asset_id: assetId,
        event_type: "transferred",
        actor_user_id: access.userId,
        detail: location ? `localisation: ${location}` : "responsable modifie",
      });
      return tenantJson(access, { asset: updated });
    }

    if (body.kind === "reservation") {
      const assetId = typeof body.asset_id === "string" ? body.asset_id : "";
      const startsAt = typeof body.starts_at === "string" ? body.starts_at : "";
      const endsAt = typeof body.ends_at === "string" ? body.ends_at : "";
      if (
        !UUID_PATTERN.test(assetId) ||
        Number.isNaN(Date.parse(startsAt)) ||
        Number.isNaN(Date.parse(endsAt)) ||
        Date.parse(endsAt) <= Date.parse(startsAt)
      ) {
        return tenantJson(access, { error: "reservation_invalide" }, { status: 400 });
      }
      const [asset, existing] = await Promise.all([
        admin
          .from("inventory_assets")
          .select("id,status")
          .eq("id", assetId)
          .eq("school_id", access.school.id)
          .maybeSingle(),
        admin
          .from("inventory_reservations")
          .select("asset_id,starts_at,ends_at,status")
          .eq("school_id", access.school.id)
          .eq("asset_id", assetId)
          .eq("status", "active")
          .limit(500),
      ]);
      const readError = asset.error ?? existing.error;
      if (readError) {
        const missing = isMissingTable(readError.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "inventaire_indisponible" },
          { status: missing ? 503 : 500 }
        );
      }
      if (!asset.data) {
        return tenantJson(access, { error: "equipement_introuvable" }, { status: 404 });
      }
      if (asset.data.status === "disposed" || asset.data.status === "out_of_service") {
        return tenantJson(access, { error: "equipement_indisponible" }, { status: 409 });
      }
      if (
        reservationConflicts(existing.data ?? [], {
          asset_id: assetId,
          starts_at: startsAt,
          ends_at: endsAt,
        })
      ) {
        return tenantJson(access, { error: "chevauchement_reservation" }, { status: 409 });
      }
      const { data, error } = await admin
        .from("inventory_reservations")
        .insert({
          school_id: access.school.id,
          asset_id: assetId,
          reserved_by: access.userId,
          starts_at: startsAt,
          ends_at: endsAt,
        })
        .select("id,asset_id,starts_at,ends_at,status")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "reservation_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      return tenantJson(access, { reservation: data }, { status: 201 });
    }

    if (body.kind === "work_order") {
      const assetId = typeof body.asset_id === "string" ? body.asset_id : "";
      const summary = typeof body.summary === "string" ? body.summary.trim() : "";
      if (!UUID_PATTERN.test(assetId) || summary.length < 3 || summary.length > 500) {
        return tenantJson(access, { error: "ordre_travail_invalide" }, { status: 400 });
      }
      const { data: asset, error: assetError } = await admin
        .from("inventory_assets")
        .select("id")
        .eq("id", assetId)
        .eq("school_id", access.school.id)
        .maybeSingle();
      if (assetError) {
        const missing = isMissingTable(assetError.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "inventaire_indisponible" },
          { status: missing ? 503 : 500 }
        );
      }
      if (!asset) {
        return tenantJson(access, { error: "equipement_introuvable" }, { status: 404 });
      }
      const { data, error } = await admin
        .from("inventory_work_orders")
        .insert({
          school_id: access.school.id,
          asset_id: assetId,
          kind: body.work_kind === "preventive" ? "preventive" : "corrective",
          summary,
          due_at: typeof body.due_at === "string" ? body.due_at : null,
          reported_by: access.userId,
        })
        .select("id,asset_id,kind,summary,status,due_at")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "creation_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      await admin.from("inventory_events").insert({
        school_id: access.school.id,
        asset_id: assetId,
        event_type: "work_order_opened",
        actor_user_id: access.userId,
        detail: summary.slice(0, 500),
      });
      return tenantJson(access, { work_order: data }, { status: 201 });
    }

    return tenantJson(access, { error: "type_invalide" }, { status: 400 });
  } catch {
    return tenantJson(access, { error: "inventaire_indisponible" }, { status: 500 });
  }
}
