import { NextResponse, type NextRequest } from "next/server";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  emailSafePayload,
  resolveDelivery,
  validateNotificationEvent,
} from "@/lib/notification-events";

type Context = { params: Promise<{ slug: string }> };

/**
 * POST /api/schools/[slug]/notification-events — émission d'un événement
 * métier confirmé dans l'outbox (#221).
 *
 * Réservé aux rôles académiques/admissions du tenant ; le destinataire
 * doit être membre actif du même établissement. Idempotent par clé de
 * dédoublonnage : rejouer ne crée aucun doublon. Aucun fournisseur
 * e-mail n'est configuré : le canal e-mail est journalisé supprimé,
 * jamais envoyé. Repli 503 tant que la migration 20261227000022 n'est
 * pas appliquée en Production.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const rl = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:notification-events",
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_write",
    "admissions_write",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const recipientUserId =
    typeof body.recipient_user_id === "string" ? body.recipient_user_id : "";
  if (!UUID_PATTERN.test(recipientUserId)) {
    return tenantJson(access, { error: "destinataire_invalide" }, { status: 400 });
  }

  const validated = validateNotificationEvent(
    {
      event_code: typeof body.event_code === "string" ? body.event_code : "",
      dedupe_key: typeof body.dedupe_key === "string" ? body.dedupe_key : "",
      payload:
        body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
          ? (body.payload as Record<string, unknown>)
          : undefined,
      action_path: typeof body.action_path === "string" ? body.action_path : "",
    },
    access.school.slug
  );
  if (!validated.ok) {
    return tenantJson(access, { error: validated.error }, { status: 400 });
  }
  const event = validated.value;

  try {
    const admin = createSupabaseAdmin();

    const { data: recipient, error: recipientError } = await admin
      .from("school_memberships")
      .select("user_id")
      .eq("school_id", access.school.id)
      .eq("user_id", recipientUserId)
      .eq("status", "active")
      .maybeSingle();
    if (recipientError) {
      return tenantJson(access, { error: "destinataire_indisponible" }, { status: 500 });
    }
    if (!recipient) {
      return tenantJson(access, { error: "destinataire_hors_tenant" }, { status: 403 });
    }

    const { data: prefs } = await admin
      .from("user_notification_preferences")
      .select("in_app_enabled,email_enabled")
      .eq("user_id", recipientUserId)
      .maybeSingle();

    const decisions = resolveDelivery(
      event,
      {
        in_app_enabled: prefs?.in_app_enabled ?? true,
        email_enabled: prefs?.email_enabled ?? true,
      },
      // Aucun fournisseur e-mail réellement configuré à ce stade.
      false
    );

    const rows = decisions.map((decision) => ({
      school_id: access.school.id,
      recipient_user_id: recipientUserId,
      event_code: event.event_code,
      dedupe_key: event.dedupe_key,
      channel: decision.channel,
      mandatory: event.mandatory,
      status: decision.status,
      suppression_reason: decision.reason,
      payload:
        decision.channel === "email" ? emailSafePayload(event) : event.payload,
      action_path: event.action_path,
    }));

    const { data: inserted, error: insertError } = await admin
      .from("notification_outbox")
      .upsert(rows, {
        onConflict: "school_id,recipient_user_id,event_code,dedupe_key,channel",
        ignoreDuplicates: true,
      })
      .select("id,channel,status");
    if (insertError) {
      const missing =
        insertError.code === "42P01" || insertError.code === "PGRST205";
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "outbox_indisponible" },
        { status: missing ? 503 : 500 }
      );
    }

    return tenantJson(access, {
      event_code: event.event_code,
      decisions,
      inserted: inserted ?? [],
      replayed: (inserted ?? []).length === 0,
    });
  } catch {
    return tenantJson(access, { error: "outbox_indisponible" }, { status: 500 });
  }
}

