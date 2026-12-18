import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  canGenerateFeeObligations,
  parseFeeObligationGenerationReport,
} from "@/lib/fee-schedule";

/**
 * POST /api/schools/[slug]/accounting/fee-schedules/[id]/generate-obligations
 * (#312)
 *
 * Direction/admin/comptabilité uniquement. Génère, via RPC atomique qui
 * revérifie tenant et rôle en base, une obligation `fees` par ligne de la
 * grille publiée et par classe des inscriptions validées/actives de la
 * formation/année. Tarif figé, rejeu sans doublon ni modification des
 * obligations existantes, rapport de génération retourné et journalisé.
 * Aucune grille non publiée ne peut générer d'obligation.
 */

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest, context: Context) {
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
  if (!canGenerateFeeObligations(access.role)) {
    return NextResponse.json(
      { error: "permission_bareme_requise" },
      { status: 403 }
    );
  }

  const rateLimit = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:fee-obligation-generation",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const { data, error } = await access.supabase.rpc(
    "generate_fee_schedule_obligations",
    { p_schedule_id: id }
  );
  if (error) {
    const message = error.message ?? "";
    const code = error.code ?? "";
    if (
      code === "PGRST202" ||
      code === "42883" ||
      code === "42P01" ||
      message.includes("generate_fee_schedule_obligations")
    ) {
      return NextResponse.json(
        { error: "fonctionnalite_non_deployee" },
        { status: 503 }
      );
    }
    if (message.includes("fee_schedule_not_found")) {
      return NextResponse.json({ error: "bareme_introuvable" }, { status: 404 });
    }
    if (
      message.includes("fee_schedule_not_published") ||
      message.includes("fee_schedule_empty")
    ) {
      return NextResponse.json({ error: "bareme_non_publie" }, { status: 409 });
    }
    if (message.includes("fee_obligation_generation_forbidden")) {
      return NextResponse.json(
        { error: "permission_bareme_requise" },
        { status: 403 }
      );
    }
    return NextResponse.json(
      { error: "generation_obligations_impossible" },
      { status: 500 }
    );
  }

  const report = parseFeeObligationGenerationReport(data);
  if (!report) {
    return NextResponse.json(
      { error: "generation_obligations_impossible" },
      { status: 500 }
    );
  }

  const response = NextResponse.json({ generation: report });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
