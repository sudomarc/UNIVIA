import { randomBytes } from "node:crypto";
import { type NextRequest } from "next/server";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
} from "@/lib/academic-route-auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  hashPartnerSecret,
  isSafeWebhookUrl,
  partnerKeyPrefix,
  validatePartnerScopes,
} from "@/lib/partner-api";
import { NOTIFICATION_EVENT_CATALOG } from "@/lib/notification-events";

type Context = { params: Promise<{ slug: string }> };

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

/**
 * GET /api/schools/[slug]/partner-integrations — clés (préfixes
 * seulement, jamais les secrets) et abonnements webhook du tenant.
 * Direction/Admin uniquement. Repli 503 avant migration 20261227000025.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!["director", "admin"].includes(access.role)) {
    return tenantJson(access, { error: "direction_uniquement" }, { status: 403 });
  }

  try {
    const admin = createSupabaseAdmin();
    const [keys, subscriptions] = await Promise.all([
      admin
        .from("partner_api_keys")
        .select("id,name,key_prefix,scopes,status,expires_at,last_used_at,created_at")
        .eq("school_id", access.school.id)
        .order("created_at", { ascending: false }),
      admin
        .from("partner_webhook_subscriptions")
        .select("id,url,event_types,status,integration_name,created_at")
        .eq("school_id", access.school.id)
        .order("created_at", { ascending: false }),
    ]);
    const error = keys.error ?? subscriptions.error;
    if (error) {
      const missing = isMissingTable(error.code);
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "integrations_indisponibles" },
        { status: missing ? 503 : 500 }
      );
    }
    return tenantJson(access, {
      api_keys: keys.data ?? [],
      webhook_subscriptions: subscriptions.data ?? [],
    });
  } catch {
    return tenantJson(access, { error: "integrations_indisponibles" }, { status: 500 });
  }
}

/**
 * POST — crée une clé scopée (secret affiché une seule fois, stocké
 * haché) ou un abonnement webhook désactivé par défaut.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!["director", "admin"].includes(access.role)) {
    return tenantJson(access, { error: "direction_uniquement" }, { status: 403 });
  }

  const rl = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "tenant:partner-integrations",
  });
  if (!rl.allowed) {
    return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  }

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  try {
    const admin = createSupabaseAdmin();

    if (body.kind === "api_key") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (name.length < 2 || name.length > 120) {
        return tenantJson(access, { error: "nom_invalide" }, { status: 400 });
      }
      const scopes = validatePartnerScopes(
        Array.isArray(body.scopes)
          ? body.scopes.filter((s): s is string => typeof s === "string")
          : []
      );
      if (!scopes.ok) {
        return tenantJson(access, { error: scopes.error }, { status: 400 });
      }
      const secret = `univia_${randomBytes(32).toString("base64url")}`;
      const { data, error } = await admin
        .from("partner_api_keys")
        .insert({
          school_id: access.school.id,
          name,
          key_prefix: partnerKeyPrefix(secret),
          key_hash: hashPartnerSecret(secret),
          scopes: scopes.value,
          created_by: access.userId,
        })
        .select("id,name,key_prefix,scopes,status,created_at")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "creation_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      // Secret montré une seule fois ; seul son haché est conservé.
      return tenantJson(access, { api_key: data, secret_once: secret }, { status: 201 });
    }

    if (body.kind === "webhook_subscription") {
      const url = typeof body.url === "string" ? body.url : "";
      if (!isSafeWebhookUrl(url)) {
        return tenantJson(access, { error: "url_webhook_non_autorisee" }, { status: 400 });
      }
      const eventTypes = Array.isArray(body.event_types)
        ? body.event_types.filter((e): e is string => typeof e === "string")
        : [];
      if (
        eventTypes.length === 0 ||
        eventTypes.some((e) => !(e in NOTIFICATION_EVENT_CATALOG))
      ) {
        return tenantJson(access, { error: "evenements_invalides" }, { status: 400 });
      }
      const secret = randomBytes(32).toString("base64url");
      const { data, error } = await admin
        .from("partner_webhook_subscriptions")
        .insert({
          school_id: access.school.id,
          url,
          event_types: eventTypes,
          secret_hash: hashPartnerSecret(secret),
          status: "disabled",
          integration_name:
            typeof body.integration_name === "string"
              ? body.integration_name.slice(0, 120)
              : null,
          created_by: access.userId,
        })
        .select("id,url,event_types,status,created_at")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "creation_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      return tenantJson(
        access,
        { webhook_subscription: data, secret_once: secret },
        { status: 201 }
      );
    }

    return tenantJson(access, { error: "type_invalide" }, { status: 400 });
  } catch {
    return tenantJson(access, { error: "creation_impossible" }, { status: 500 });
  }
}
