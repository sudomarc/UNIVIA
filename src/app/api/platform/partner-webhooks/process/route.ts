import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSignedInAccount } from "@/lib/account-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { decideWebhookDelivery } from "@/lib/partner-webhook-worker";

/**
 * POST /api/platform/partner-webhooks/process — worker webhooks
 * dormant (#435), opérateur plateforme (dev) uniquement.
 *
 * Traite une tranche bornée de livraisons en file. Tant que les
 * abonnements sont désactivés/révoqués (défaut) ou que le coffre de
 * secrets serveur n'existe pas (seul le hash du secret est stocké),
 * AUCUN envoi sortant n'est tenté : chaque livraison échue est
 * supprimée proprement (`dead` + code d'erreur journalisé), sans
 * consommer de tentative. Cette route ne contient aucun appel réseau
 * sortant. Repli 503 tant que la migration 20261227000025 n'est pas
 * appliquée.
 */

const BATCH_LIMIT = 50;

function isMissing(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

export async function POST(request: NextRequest) {
  const account = await resolveSignedInAccount(
    requestAccessToken(request) ?? "",
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!account) {
    return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  }
  if (account.role !== "dev") {
    return NextResponse.json({ error: "role_dev_requis" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "platform:partner-webhook-worker",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  try {
    const admin = createSupabaseAdmin();
    const nowIso = new Date().toISOString();
    const { data: deliveries, error: deliveriesError } = await admin
      .from("partner_webhook_deliveries")
      .select("id,subscription_id,status,attempts,next_attempt_at")
      .in("status", ["queued", "failed"])
      .order("created_at", { ascending: true })
      .limit(BATCH_LIMIT);
    if (deliveriesError) {
      const missing = isMissing(deliveriesError.code);
      return NextResponse.json(
        { error: missing ? "fonctionnalite_non_deployee" : "file_indisponible" },
        { status: missing ? 503 : 500 }
      );
    }

    const queue = deliveries ?? [];
    const subscriptionIds = [...new Set(queue.map((d) => d.subscription_id as string))];
    const statusBySubscription = new Map<string, string>();
    if (subscriptionIds.length > 0) {
      const { data: subscriptions, error: subscriptionsError } = await admin
        .from("partner_webhook_subscriptions")
        .select("id,status")
        .in("id", subscriptionIds);
      if (subscriptionsError) {
        const missing = isMissing(subscriptionsError.code);
        return NextResponse.json(
          { error: missing ? "fonctionnalite_non_deployee" : "file_indisponible" },
          { status: missing ? 503 : 500 }
        );
      }
      for (const sub of subscriptions ?? []) {
        statusBySubscription.set(sub.id as string, sub.status as string);
      }
    }

    let suppressed = 0;
    let waiting = 0;
    const byErrorCode: Record<string, number> = {};
    for (const delivery of queue) {
      const decision = decideWebhookDelivery({
        subscriptionStatus:
          statusBySubscription.get(delivery.subscription_id as string) ?? "disabled",
        delivery: {
          status: delivery.status as string,
          attempts: delivery.attempts as number,
          next_attempt_at: delivery.next_attempt_at as string | null,
        },
        // Aucun coffre de secrets serveur pour l'instant : rien ne part.
        secretAvailable: false,
        nowIso,
      });
      if (decision.action === "wait") {
        waiting += 1;
        continue;
      }
      if (decision.action === "ready") {
        // Inatteignable sans coffre de secrets ; garde défensive.
        waiting += 1;
        continue;
      }
      const { error: updateError } = await admin
        .from("partner_webhook_deliveries")
        .update({
          status: "dead",
          last_error_code: decision.error_code,
          next_attempt_at: null,
          updated_at: nowIso,
        })
        .eq("id", delivery.id)
        .in("status", ["queued", "failed"]);
      if (updateError) {
        return NextResponse.json(
          { error: "journal_livraison_impossible", suppressed, waiting },
          { status: 500 }
        );
      }
      suppressed += 1;
      byErrorCode[decision.error_code] =
        (byErrorCode[decision.error_code] ?? 0) + 1;
    }

    const response = NextResponse.json({
      processed: queue.length,
      suppressed,
      waiting,
      sent: 0,
      by_error_code: byErrorCode,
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
