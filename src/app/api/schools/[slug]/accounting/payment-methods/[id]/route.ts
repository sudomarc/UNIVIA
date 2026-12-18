import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  canManagePaymentMethods,
  parsePaymentMethodActivation,
} from "@/lib/payment-method";

/**
 * PATCH /api/schools/[slug]/accounting/payment-methods/[id] (#313)
 *
 * Direction/admin uniquement, tenant revérifié serveur. Active ou
 * désactive un moyen de paiement sans jamais le supprimer : l'historique
 * des paiements (moyen, référence, preuve) reste intact, et le trigger
 * base `guard_payment_method_scope` refuse tout nouveau paiement ou
 * changement de moyen vers un moyen désactivé ou d'un autre tenant.
 * Rejeu du même état = aucun changement.
 */

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { access } = auth;
  if (!canManagePaymentMethods(access.role)) {
    return NextResponse.json(
      { error: "permission_moyens_paiement_requise" },
      { status: 403 }
    );
  }

  const rateLimit = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:payment-method-toggle",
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
  const parsed = parsePaymentMethodActivation(
    payload as { is_active?: unknown }
  );
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const { data: current, error: readError } = await access.supabase
    .from("payment_methods")
    .select("id,name,type,is_active,created_at,updated_at")
    .eq("id", id)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (readError) {
    const code = (readError as { code?: string }).code;
    if (code === "42P01" || code === "PGRST205" || code === "42703") {
      return NextResponse.json(
        { error: "fonctionnalite_non_deployee" },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "moyens_paiement_indisponibles" },
      { status: 500 }
    );
  }
  if (!current) {
    return NextResponse.json(
      { error: "moyen_paiement_introuvable" },
      { status: 404 }
    );
  }

  if (current.is_active === parsed.isActive) {
    const response = NextResponse.json({
      payment_method: current,
      unchanged: true,
    });
    if (access.session) setSessionCookies(response, access.session);
    return response;
  }

  const { data: updated, error: updateError } = await access.supabase
    .from("payment_methods")
    .update({ is_active: parsed.isActive })
    .eq("id", id)
    .eq("school_id", access.school.id)
    .eq("is_active", current.is_active)
    .select("id,name,type,is_active,created_at,updated_at")
    .maybeSingle();
  if (updateError) {
    return NextResponse.json(
      { error: "bascule_moyen_paiement_impossible" },
      { status: 500 }
    );
  }
  if (!updated) {
    return NextResponse.json(
      { error: "moyen_paiement_modifie_concurremment" },
      { status: 409 }
    );
  }

  const response = NextResponse.json({
    payment_method: updated,
    unchanged: false,
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
