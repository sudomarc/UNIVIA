import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { parseScholarshipModification } from "@/lib/scholarship";

/**
 * PATCH .../accounting/scholarships/[id] (#314)
 * Modification d'une décision par la Direction uniquement, traçable :
 * nouvelle révision motivée, ancienne décision `superseded` conservée.
 * Une décision déjà appliquée par la comptabilité est refusée (409).
 * Corps : mêmes champs que la création + modification_reason.
 */

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const RPC_ERROR_STATUS: Record<string, number> = {
  permission_direction_requise: 403,
  avantage_introuvable: 404,
  avantage_non_actif: 409,
  avantage_deja_applique_modification_refusee: 409,
  decision_avantage_invalide: 400,
};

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
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (access.role !== "director") {
    return NextResponse.json({ error: "permission_direction_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:scholarship-modify",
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
  const parsed = parseScholarshipModification(
    payload as Parameters<typeof parseScholarshipModification>[0]
  );
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { decision, modificationReason } = parsed;

  const { data, error } = await access.supabase.rpc("modify_scholarship_decision", {
    p_scholarship_id: id,
    p_kind: decision.kind,
    p_percentage: decision.percentage,
    p_amount_gnf: decision.amountGnf,
    p_reason: decision.reason,
    p_modification_reason: modificationReason,
    p_valid_from: decision.validFrom,
    p_valid_to: decision.validTo,
    p_funder: decision.funder,
  });
  if (error) {
    const code = (error as { code?: string }).code;
    if (code === "PGRST202" || code === "42883") {
      return NextResponse.json(
        { error: "fonctionnalite_non_deployee" },
        { status: 503 }
      );
    }
    const known = Object.keys(RPC_ERROR_STATUS).find((key) =>
      error.message?.includes(key)
    );
    if (known) {
      return NextResponse.json({ error: known }, { status: RPC_ERROR_STATUS[known] });
    }
    return NextResponse.json({ error: "modification_avantage_impossible" }, { status: 500 });
  }

  const response = NextResponse.json({ scholarship: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
