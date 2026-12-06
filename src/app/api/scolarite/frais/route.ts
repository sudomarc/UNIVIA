import { NextResponse, type NextRequest } from "next/server";
import {
  REFRESH_COOKIE,
  requestAccessToken,
  createServerSupabase,
  requireAdmin,
  setSessionCookies,
} from "@/lib/auth";
import { validateFrais } from "@/lib/scolarite";
import { EntitlementError, requireModuleAccess } from "@/lib/entitlements";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const schoolId = auth.user.schoolId;
  if (!schoolId) {
    return NextResponse.json({ error: "contexte_etablissement_requis" }, { status: 400 });
  }

  try {
    await requireModuleAccess(auth.session?.access_token ?? accessToken ?? "", {
      requiredModule: "finance",
      expectedSchoolId: schoolId,
      allowGracePeriod: true,
    });
  } catch (error) {
    if (error instanceof EntitlementError) {
      return NextResponse.json({ error: error.message, details: error.details }, { status: error.status });
    }
    return NextResponse.json({ error: "verification_entitlements_echouee" }, { status: 503 });
  }

  // Require explicit tenant context: schoolId must come from the authenticated user's membership.
  const schoolId = auth.user.schoolId;
  if (!schoolId) {
    return NextResponse.json({ error: "contexte_etablissement_requis" }, { status: 400 });
  }

  try {
    await requireModuleAccess(auth.session?.access_token ?? accessToken ?? "", {
      requiredModule: "finance",
      expectedSchoolId: schoolId,
      allowGracePeriod: true,
    });
  } catch (error) {
    if (error instanceof EntitlementError) {
      return NextResponse.json({ error: error.message, details: error.details }, { status: error.status });
    }
    return NextResponse.json({ error: "verification_entitlements_echouee" }, { status: 503 });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "api:scolarite:fees" });
  if (!rl.allowed) {
    const retryAfter = Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      { error: "trop_de_requetes", retryAfter },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  }

  const params = request.nextUrl.searchParams;
  const classeId = params.get("classe");
  if (classeId && !UUID.test(classeId)) {
    return NextResponse.json({ error: "classe_invalide" }, { status: 400 });
  }

  const supabase = createServerSupabase(auth.session?.access_token ?? accessToken);
  let query = supabase
    .from("fees")
    .select("id,classe_id,libelle,annee_scolaire,montant_gnf,echeance")
    .eq("school_id", schoolId)
    .order("annee_scolaire", { ascending: false })
    .order("libelle", { ascending: true });
  if (classeId) query = query.eq("classe_id", classeId);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ frais: data ?? [] });
  if (auth.session) setSessionCookies(response, auth.session);
  return response;
}

export async function POST(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "api:scolarite:fees:create" });
  if (!rl.allowed) {
    const retryAfter = Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      { error: "trop_de_requetes", retryAfter },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  }

  const body = await request.json().catch(() => null);
  const valid = validateFrais(body);
  if (!valid.ok) return NextResponse.json({ error: valid.error }, { status: 400 });

  const supabase = createServerSupabase(auth.session?.access_token ?? accessToken);
  const { data: classe, error: classeError } = await supabase
    .from("classes")
    .select("id")
    .eq("id", body.classe_id)
    .eq("school_id", schoolId)
    .is("archived_at", null)
    .maybeSingle();
  if (classeError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!classe) return NextResponse.json({ error: "classe_introuvable" }, { status: 404 });

  const { data, error } = await supabase
    .from("fees")
    .insert({
      school_id: schoolId,
      classe_id: body.classe_id,
      libelle: body.libelle.trim(),
      annee_scolaire: body.annee_scolaire,
      montant_gnf: body.montant_gnf,
      echeance: body.echeance || null,
    })
    .select("id,classe_id,libelle,annee_scolaire,montant_gnf,echeance")
    .single();
  if (error) return NextResponse.json({ error: "enregistrement_impossible" }, { status: 500 });

  const response = NextResponse.json({ ok: true, frais: data }, { status: 201 });
  if (auth.session) setSessionCookies(response, auth.session);
  return response;
}
