import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSignedInAccount } from "@/lib/account-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { UUID_PATTERN } from "@/lib/academic-route-auth";
import {
  checkPlatformTransitionInput,
  decideSubscriptionTransition,
  type SubscriptionStatus,
} from "@/lib/subscription-lifecycle";

/**
 * POST /api/platform/subscriptions/transition — transition d'abonnement
 * plateforme uniquement (#210). Le tenant ne s'active, ne se suspend ni
 * ne se résilie lui-même (route tenant fermée en 403). Transition
 * manuelle tracée dans subscription_events avec acteur et motif ;
 * motif obligatoire pour suspendre/résilier ; aucune transition
 * automatique acceptée par cette surface. Repli 503 tant que les
 * migrations 20261227000018/38 ne sont pas appliquées.
 */
export async function POST(request: NextRequest) {
  const account = await resolveSignedInAccount(
    requestAccessToken(request) ?? "",
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!account) {
    return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  }
  if (account.role !== "dev") {
    return NextResponse.json(
      { error: "transition_abonnement_plateforme_requise" },
      { status: 403 }
    );
  }

  const rateLimit = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "platform:subscription-transition",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const schoolId = typeof body.school_id === "string" ? body.school_id : "";
  if (!UUID_PATTERN.test(schoolId)) {
    return NextResponse.json({ error: "etablissement_invalide" }, { status: 400 });
  }
  const checked = checkPlatformTransitionInput(body);
  if (!checked.ok) {
    return NextResponse.json({ error: checked.error }, { status: 400 });
  }
  const { to, reason } = checked.value;

  try {
    const admin = createSupabaseAdmin();

    // Vérifier la présence du journal avant toute mutation : sans la
    // migration, on ne transitionne pas sans trace.
    const { error: journalError } = await admin
      .from("subscription_events")
      .select("id")
      .limit(1);
    if (journalError) {
      const missing =
        journalError.code === "42P01" || journalError.code === "PGRST205";
      return NextResponse.json(
        {
          error: missing
            ? "fonctionnalite_non_deployee"
            : "transition_indisponible",
        },
        { status: missing ? 503 : 500 }
      );
    }

    const { data: subscription, error: subError } = await admin
      .from("school_subscriptions")
      .select("id,school_id,status,contract_rule_validated")
      .eq("school_id", schoolId)
      .maybeSingle();
    if (subError) {
      const missing = subError.code === "42703" || subError.code === "PGRST204";
      return NextResponse.json(
        {
          error: missing
            ? "fonctionnalite_non_deployee"
            : "transition_indisponible",
        },
        { status: missing ? 503 : 500 }
      );
    }
    if (!subscription) {
      return NextResponse.json({ error: "abonnement_introuvable" }, { status: 404 });
    }

    const from = subscription.status as SubscriptionStatus;
    if (from === to) {
      const response = NextResponse.json({
        subscription_id: subscription.id,
        from_status: from,
        to_status: to,
        replayed: true,
      });
      if (account.session) setSessionCookies(response, account.session);
      return response;
    }

    const decision = decideSubscriptionTransition({
      from,
      to,
      actorRole: "dev",
      reason,
      automatic: false,
      contractRuleValidated: subscription.contract_rule_validated === true,
    });
    if (!decision.ok) {
      return NextResponse.json({ error: decision.error }, { status: 409 });
    }

    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { status: to, updated_at: now };
    if (to === "paused") {
      patch.suspended_at = now;
      patch.suspension_reason = reason;
    }
    if (to === "active") {
      patch.suspended_at = null;
      patch.suspension_reason = null;
    }
    if (to === "cancelled") {
      patch.cancelled_at = now;
      patch.cancelled_reason = reason;
    }

    // Concurrence : ne transitionner que depuis l'état lu.
    const { data: updated, error: updateError } = await admin
      .from("school_subscriptions")
      .update(patch)
      .eq("id", subscription.id)
      .eq("status", from)
      .select("id,status")
      .maybeSingle();
    if (updateError) {
      const missing =
        updateError.code === "42703" || updateError.code === "PGRST204";
      return NextResponse.json(
        {
          error: missing
            ? "fonctionnalite_non_deployee"
            : "transition_impossible",
        },
        { status: missing ? 503 : 500 }
      );
    }
    if (!updated) {
      return NextResponse.json({ error: "transition_concurrente" }, { status: 409 });
    }

    const { error: eventError } = await admin.from("subscription_events").insert({
      subscription_id: subscription.id,
      school_id: schoolId,
      from_status: from,
      to_status: to,
      actor_id: account.user.id,
      actor_role: "dev",
      reason,
      automatic: false,
    });
    if (eventError) {
      // Transition appliquée mais journal en échec : le signaler sans
      // prétendre un succès complet.
      return NextResponse.json(
        { error: "transition_appliquee_journal_en_echec" },
        { status: 500 }
      );
    }

    await admin.from("audit_logs").insert({
      school_id: schoolId,
      actor_id: account.user.id,
      actor_role: "dev",
      action: "UPDATE",
      entity_table: "school_subscriptions",
      entity_id: subscription.id,
      new_data: { from_status: from, to_status: to },
    });

    const response = NextResponse.json({
      subscription_id: subscription.id,
      from_status: from,
      to_status: to,
      replayed: false,
    });
    if (account.session) setSessionCookies(response, account.session);
    return response;
  } catch {
    return NextResponse.json(
      { error: "configuration_admin_indisponible" },
      { status: 503 }
    );
  }
}
