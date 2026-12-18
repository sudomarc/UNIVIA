import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { parsePaymentMethodInput } from "@/lib/payment-method";

/**
 * Moyens de paiement configurés par établissement (#313).
 * GET : direction/admin/comptabilité. POST : direction/admin uniquement
 * (configuration d'établissement, cf. RLS 20261225000003). Aucun
 * prestataire marchand intégré : le flux manuel reste opérationnel.
 */

type Context = { params: Promise<{ slug: string }> };

async function authorize(request: NextRequest, context: Context, roles: string[]) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return { ok: false as const, response: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  }
  if (!roles.includes(auth.access.role)) {
    return { ok: false as const, response: NextResponse.json({ error: "permission_moyens_paiement_requise" }, { status: 403 }) };
  }
  return { ok: true as const, access: auth.access };
}

export async function GET(request: NextRequest, context: Context) {
  const auth = await authorize(request, context, ["director", "admin", "accountant"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const { data, error } = await access.supabase
    .from("payment_methods")
    .select("id,name,type,is_active,created_at,updated_at")
    .eq("school_id", access.school.id)
    .order("name");
  if (error) {
    const code = (error as { code?: string }).code;
    if (code === "42P01" || code === "PGRST205" || code === "42703") {
      return NextResponse.json(
        { error: "fonctionnalite_non_deployee" },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "moyens_paiement_indisponibles" }, { status: 500 });
  }

  const response = NextResponse.json({ payment_methods: data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const auth = await authorize(request, context, ["director", "admin"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rateLimit = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:payment-methods",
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
  const parsed = parsePaymentMethodInput(payload as Record<string, unknown>);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const { data, error } = await access.supabase
    .from("payment_methods")
    .insert({
      school_id: access.school.id,
      name: parsed.name,
      type: parsed.type,
      is_active: parsed.isActive,
    })
    .select("id,name,type,is_active,created_at")
    .single();
  if (error) {
    const status = error.code === "23505" ? 409 : 500;
    return NextResponse.json({ error: "creation_moyen_paiement_impossible" }, { status });
  }

  const response = NextResponse.json({ payment_method: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
