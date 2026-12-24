import { NextResponse, type NextRequest } from "next/server";
import {
  authorizeAcademicRequestAny,
  tenantJson,
} from "@/lib/academic-route-auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { processNotificationOutboxFromServer } from "@/lib/notification-outbox-server";

type Context = { params: Promise<{ slug: string }> };

/**
 * POST /api/schools/[slug]/notification-events/worker — traitement de
 * l'outbox du tenant (#221/#586). Déclenchement staff authentifié en
 * attendant un ordonnanceur plateforme ; aucun envoi réel : sans
 * fournisseur e-mail configuré, le canal e-mail est supprimé et
 * journalisé, l'in-app est marqué délivré, WhatsApp/SMS passent par le
 * fournisseur simulé (statut `simulated`, `real_send: false`, jamais
 * présentés comme envoyés). Retries bornés avec backoff, journal de
 * tentatives append-only. Repli 503 tant que les migrations outbox
 * (20261227000022, 20270102000000) ne sont pas appliquées en Production.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const rl = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "tenant:notification-worker",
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
  try {
    const summary = await processNotificationOutboxFromServer({
      schoolId: access.school.id,
      limit: 50,
    });
    return tenantJson(access, { summary });
  } catch (error) {
    const missing =
      error instanceof Error &&
      error.message === "fonctionnalite_non_deployee";
    return tenantJson(
      access,
      { error: missing ? "fonctionnalite_non_deployee" : "outbox_indisponible" },
      { status: missing ? 503 : 500 }
    );
  }
}
