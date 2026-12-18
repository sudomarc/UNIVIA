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
  CAMPUS_SERVICE_KINDS,
  checkServiceAssignment,
  isCampusServiceKind,
  validateCampusServiceActivation,
  type CampusServiceKind,
} from "@/lib/campus-services";

type Context = { params: Promise<{ slug: string }> };

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

/**
 * GET /api/schools/[slug]/campus-services — réglages des trois services
 * (désactivés par défaut) et ressources des seuls services activés
 * (#440). Repli 503 avant migration 20261227000030.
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
    const [settings, resources] = await Promise.all([
      admin
        .from("campus_service_settings")
        .select("service,enabled,validated_need_reference,owner_role")
        .eq("school_id", access.school.id),
      admin
        .from("campus_service_resources")
        .select("id,service,name,location,capacity,occupied,status")
        .eq("school_id", access.school.id)
        .order("name")
        .limit(500),
    ]);
    const error = settings.error ?? resources.error;
    if (error) {
      const missing = isMissingTable(error.code);
      return tenantJson(
        access,
        {
          error: missing
            ? "fonctionnalite_non_deployee"
            : "services_campus_indisponibles",
        },
        { status: missing ? 503 : 500 }
      );
    }
    const byService = new Map(
      (settings.data ?? []).map((row) => [row.service as string, row])
    );
    const enabledServices = new Set(
      (settings.data ?? [])
        .filter((row) => row.enabled)
        .map((row) => row.service as string)
    );
    return tenantJson(access, {
      settings: CAMPUS_SERVICE_KINDS.map(
        (service) =>
          byService.get(service) ?? {
            service,
            enabled: false,
            validated_need_reference: null,
            owner_role: null,
          }
      ),
      resources: (resources.data ?? []).filter((row) =>
        enabledServices.has(row.service as string)
      ),
    });
  } catch {
    return tenantJson(
      access,
      { error: "services_campus_indisponibles" },
      { status: 500 }
    );
  }
}

/**
 * POST — réglage d'un service, ressource, affectation ou annulation.
 * Direction/Admin pour l'activation ; affectation seulement si service
 * activé et capacité disponible (compteur atomique borné en base).
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_write",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!["director", "admin", "registrar"].includes(access.role)) {
    return tenantJson(access, { error: "role_non_habilite" }, { status: 403 });
  }

  const rl = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:campus-services",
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
      if (!isCampusServiceKind(body.service)) {
        return tenantJson(access, { error: "service_invalide" }, { status: 400 });
      }
      const service: CampusServiceKind = body.service;
      const enabled = body.enabled === true;
      const reference =
        typeof body.validated_need_reference === "string"
          ? body.validated_need_reference
          : null;
      const ownerRole =
        typeof body.owner_role === "string" ? body.owner_role : null;
      const validated = validateCampusServiceActivation({
        service,
        enabled,
        validated_need_reference: reference,
        owner_role: ownerRole,
      });
      if (!validated.ok) {
        return tenantJson(access, { error: validated.error }, { status: 400 });
      }
      const { data, error } = await admin
        .from("campus_service_settings")
        .upsert(
          {
            school_id: access.school.id,
            service,
            enabled,
            validated_need_reference: reference,
            owner_role: ownerRole,
            updated_by: access.userId,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "school_id,service" }
        )
        .select("service,enabled,validated_need_reference,owner_role")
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

    if (body.kind === "resource") {
      if (!isCampusServiceKind(body.service)) {
        return tenantJson(access, { error: "service_invalide" }, { status: 400 });
      }
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const capacity = body.capacity;
      if (
        name.length < 1 ||
        name.length > 200 ||
        typeof capacity !== "number" ||
        !Number.isInteger(capacity) ||
        capacity < 1 ||
        capacity > 100000
      ) {
        return tenantJson(access, { error: "ressource_invalide" }, { status: 400 });
      }
      const { data, error } = await admin
        .from("campus_service_resources")
        .insert({
          school_id: access.school.id,
          service: body.service,
          name,
          location:
            typeof body.location === "string"
              ? body.location.slice(0, 200)
              : null,
          capacity,
        })
        .select("id,service,name,location,capacity,occupied,status")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "creation_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      return tenantJson(access, { resource: data }, { status: 201 });
    }

    if (body.kind === "assignment") {
      const resourceId =
        typeof body.resource_id === "string" ? body.resource_id : "";
      const memberUserId =
        typeof body.member_user_id === "string" ? body.member_user_id : "";
      if (!UUID_PATTERN.test(resourceId) || !UUID_PATTERN.test(memberUserId)) {
        return tenantJson(access, { error: "affectation_invalide" }, { status: 400 });
      }

      const [resource, member] = await Promise.all([
        admin
          .from("campus_service_resources")
          .select("id,service,capacity,occupied,status,version")
          .eq("id", resourceId)
          .eq("school_id", access.school.id)
          .maybeSingle(),
        admin
          .from("school_memberships")
          .select("user_id")
          .eq("school_id", access.school.id)
          .eq("user_id", memberUserId)
          .eq("status", "active")
          .maybeSingle(),
      ]);
      const readError = resource.error ?? member.error;
      if (readError) {
        const missing = isMissingTable(readError.code);
        return tenantJson(
          access,
          {
            error: missing
              ? "fonctionnalite_non_deployee"
              : "affectation_indisponible",
          },
          { status: missing ? 503 : 500 }
        );
      }
      if (!resource.data) {
        return tenantJson(access, { error: "ressource_introuvable" }, { status: 404 });
      }
      const service = resource.data.service as CampusServiceKind;

      const [settings, existing] = await Promise.all([
        admin
          .from("campus_service_settings")
          .select("enabled,validated_need_reference,owner_role")
          .eq("school_id", access.school.id)
          .eq("service", service)
          .maybeSingle(),
        admin
          .from("campus_service_assignments")
          .select("id")
          .eq("school_id", access.school.id)
          .eq("service", service)
          .eq("member_user_id", memberUserId)
          .eq("status", "active")
          .maybeSingle(),
      ]);
      if (settings.error ?? existing.error) {
        const missing = isMissingTable(
          (settings.error ?? existing.error)?.code
        );
        return tenantJson(
          access,
          {
            error: missing
              ? "fonctionnalite_non_deployee"
              : "affectation_indisponible",
          },
          { status: missing ? 503 : 500 }
        );
      }

      const decision = checkServiceAssignment({
        settings: {
          service,
          enabled: settings.data?.enabled ?? false,
          validated_need_reference:
            settings.data?.validated_need_reference ?? null,
          owner_role: settings.data?.owner_role ?? null,
        },
        resource: {
          service,
          capacity: resource.data.capacity,
          occupied: resource.data.occupied,
          status: resource.data.status as
            | "active"
            | "maintenance"
            | "closed"
            | "archived",
        },
        memberAuthorized: Boolean(member.data),
        alreadyAssigned: Boolean(existing.data),
      });
      if (!decision.allowed) {
        return tenantJson(access, { error: decision.error }, { status: 403 });
      }

      // Réservation atomique d'une place : la capacité ne peut pas être
      // dépassée, même en concurrence (compteur borné + check en base).
      const { data: claimed, error: claimError } = await admin
        .from("campus_service_resources")
        .update({
          occupied: resource.data.occupied + 1,
          version: resource.data.version + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("id", resourceId)
        .eq("school_id", access.school.id)
        .eq("status", "active")
        .eq("occupied", resource.data.occupied)
        .lt("occupied", resource.data.capacity)
        .select("id")
        .maybeSingle();
      if (claimError || !claimed) {
        return tenantJson(access, { error: "capacite_atteinte" }, { status: 409 });
      }

      const { data: assignment, error: assignmentError } = await admin
        .from("campus_service_assignments")
        .insert({
          school_id: access.school.id,
          service,
          resource_id: resourceId,
          member_user_id: memberUserId,
          created_by: access.userId,
        })
        .select("id,service,resource_id,member_user_id,status,created_at")
        .single();
      if (assignmentError || !assignment) {
        await admin
          .from("campus_service_resources")
          .update({
            occupied: resource.data.occupied,
            version: resource.data.version + 2,
            updated_at: new Date().toISOString(),
          })
          .eq("id", resourceId)
          .eq("school_id", access.school.id);
        return tenantJson(access, { error: "affectation_impossible" }, { status: 500 });
      }

      await admin.from("campus_service_events").insert({
        school_id: access.school.id,
        service,
        event_type: "assignment_created",
        resource_id: resourceId,
        assignment_id: assignment.id,
        actor_user_id: access.userId,
      });
      return tenantJson(access, { assignment }, { status: 201 });
    }

    if (body.kind === "cancel_assignment") {
      const assignmentId =
        typeof body.assignment_id === "string" ? body.assignment_id : "";
      if (!UUID_PATTERN.test(assignmentId)) {
        return tenantJson(access, { error: "affectation_invalide" }, { status: 400 });
      }
      const { data: cancelled, error: cancelError } = await admin
        .from("campus_service_assignments")
        .update({ status: "cancelled", ended_at: new Date().toISOString() })
        .eq("id", assignmentId)
        .eq("school_id", access.school.id)
        .eq("status", "active")
        .select("id,service,resource_id")
        .maybeSingle();
      if (cancelError) {
        const missing = isMissingTable(cancelError.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "annulation_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      if (!cancelled) {
        return tenantJson(access, { error: "affectation_introuvable" }, { status: 404 });
      }
      const { data: resource } = await admin
        .from("campus_service_resources")
        .select("occupied,version")
        .eq("id", cancelled.resource_id)
        .eq("school_id", access.school.id)
        .maybeSingle();
      if (resource && resource.occupied > 0) {
        await admin
          .from("campus_service_resources")
          .update({
            occupied: resource.occupied - 1,
            version: resource.version + 1,
            updated_at: new Date().toISOString(),
          })
          .eq("id", cancelled.resource_id)
          .eq("school_id", access.school.id)
          .eq("occupied", resource.occupied);
      }
      await admin.from("campus_service_events").insert({
        school_id: access.school.id,
        service: cancelled.service,
        event_type: "assignment_cancelled",
        resource_id: cancelled.resource_id,
        assignment_id: cancelled.id,
        actor_user_id: access.userId,
      });
      return tenantJson(access, { assignment: cancelled });
    }

    return tenantJson(access, { error: "type_invalide" }, { status: 400 });
  } catch {
    return tenantJson(
      access,
      { error: "services_campus_indisponibles" },
      { status: 500 }
    );
  }
}
