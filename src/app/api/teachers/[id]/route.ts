import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, requireAdmin, createServerSupabase, setSessionCookies } from "@/lib/auth";
import { isValidEmailAddress } from "@/lib/validation";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: NextRequest, context: Context) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const rateLimit = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "api:teachers:update" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  // Require explicit tenant context: schoolId must come from the authenticated user's membership.
  const schoolId = auth.user.schoolId;
  if (!schoolId) {
    return NextResponse.json({ error: "contexte_etablissement_requis" }, { status: 400 });
  }

  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const supabase = createServerSupabase(auth.session?.access_token ?? accessToken);
  const { data: current, error: currentError } = await supabase.from("teachers")
    .select("id,nom,prenom,email,telephone,hourly_rate_gnf,archived_at,is_demo")
    .eq("id", id).eq("school_id", schoolId).maybeSingle();
  if (currentError) return NextResponse.json({ error: "enseignant_indisponible" }, { status: 500 });
  if (!current) return NextResponse.json({ error: "enseignant_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};
  if (body.nom !== undefined) {
    if (typeof body.nom !== "string" || !body.nom.trim() || body.nom.trim().length > 100) {
      return NextResponse.json({ error: "nom_invalide" }, { status: 400 });
    }
    changes.nom = body.nom.trim();
  }
  for (const field of ["prenom", "telephone"] as const) {
    if (body[field] === undefined) continue;
    if (body[field] === null || body[field] === "") changes[field] = null;
    else if (typeof body[field] === "string" && body[field].trim().length <= (field === "prenom" ? 100 : 32)) {
      changes[field] = body[field].trim();
    } else return NextResponse.json({ error: `${field}_invalide` }, { status: 400 });
  }
  if (body.email !== undefined) {
    if (body.email === null || body.email === "") changes.email = null;
    else if (typeof body.email === "string" && isValidEmailAddress(body.email.trim())) {
      changes.email = body.email.trim().toLowerCase();
    } else return NextResponse.json({ error: "email_invalide" }, { status: 400 });
  }
  if (body.hourly_rate_gnf !== undefined) {
    const rate = body.hourly_rate_gnf;
    if (typeof rate !== "number" || !Number.isSafeInteger(rate) || rate < 0 || rate > 1_000_000_000) {
      return NextResponse.json({ error: "tarif_invalide" }, { status: 400 });
    }
    changes.hourly_rate_gnf = rate;
  }
  if (body.archived !== undefined) {
    if (typeof body.archived !== "boolean") return NextResponse.json({ error: "statut_invalide" }, { status: 400 });
    changes.archived_at = body.archived ? new Date().toISOString() : null;
  }
  if (Object.keys(changes).length === 0) return NextResponse.json({ error: "aucune_modification" }, { status: 400 });
  changes.updated_at = new Date().toISOString();

  const { data, error } = await supabase.from("teachers").update(changes).eq("id", id).eq("school_id", schoolId)
    .select("id,nom,prenom,email,telephone,hourly_rate_gnf,archived_at,is_demo,created_at").single();
  if (error) {
    const duplicateEmail = error.code === "23505";
    return NextResponse.json({ error: duplicateEmail ? "email_enseignant_duplique" : "modification_enseignant_impossible" }, { status: duplicateEmail ? 409 : 500 });
  }
  const response = NextResponse.json({ teacher: data });
  if (auth.session) setSessionCookies(response, auth.session);
  return response;
}
