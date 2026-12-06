import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, createServerSupabase } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";
import { requireModuleAccess, type EntitlementError } from "@/lib/entitlements";
import { SchoolCapability } from "@/lib/school-permissions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

function handleEntitlementError(error: EntitlementError): NextResponse {
  return NextResponse.json(
    { error: error.message, details: error.details },
    { status: error.status }
  );
}

async function getEntitlements(request: NextRequest, capability: SchoolCapability) {
  const accessToken = requestAccessToken(request);
  if (!accessToken) {
    const { EntitlementError } = await import("@/lib/entitlements");
    throw new EntitlementError("session_requise", 401, {});
  }
  try {
    return await requireModuleAccess(accessToken, {
      requiredModule: "academic",
      requiredCapability: capability,
      allowPlatformDev: true,
    });
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) throw e;
    const { EntitlementError } = await import("@/lib/entitlements");
    throw new EntitlementError("verification_entitlements_echouee", 500, {});
  }
}

export async function GET(request: NextRequest) {
  let entitlementsResult;
  try {
    entitlementsResult = await getEntitlements(request, "academic_read");
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) return handleEntitlementError(e);
    throw e;
  }

  // Rate limiting : 60 requêtes/minute par IP pour la consultation d'étudiants.
  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "api:students" });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "trop_de_requetes", retryAfter: Math.ceil((rl.resetAt - Date.now()) / 1000) },
      { status: 429, headers: { "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)) } }
    );
  }

  const schoolId = entitlementsResult.schoolId;
  const accessToken = requestAccessToken(request)!;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  const params = request.nextUrl.searchParams;
  const includeDemo = entitlementsResult.userRole === "dev" && params.get("demo") === "1";
  const archived = params.get("archived") === "1";
  const page = Math.max(1, Number(params.get("page") ?? 1));
  const perPage = Math.max(1, Math.min(100, Number(params.get("perPage") ?? 25)));
  const qRaw = params.get("q") ?? "";
  // Validation stricte du paramètre q: seules les alphanumeriques (a-z, A-Z, 0-9)
  // et les espaces sont autorisees. Aucun caractere special (guillemets, points,
  // virgules, caractères SQL) n'est accepte, ce qui empche toute injection SQL
  // dans la clause ilike. Les noms comportant des accents ou des hyphens peuvent
  // etre recherchés avec leur version approximative (e.g. "O'Brien" -> "Obrien").
  if (!/^[a-zA-Z0-9\s]+$/.test(qRaw)) {
    return NextResponse.json({ error: "parametre_invalide" }, { status: 400 });
  }
  const q = qRaw.trim().slice(0, 80);
  let query = createServerSupabase(accessToken)
    .from("students")
    .select("id, nom, prenom, code_qr, classe_id, email, telephone, photo_url, archived_at, is_demo, created_at", { count: "exact" })
    .eq("school_id", schoolId)
    .order("nom")
    .range((page - 1) * perPage, page * perPage - 1);
  query = query.eq("is_demo", includeDemo);
  query = archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  if (params.get("classe")) query = query.eq("classe_id", params.get("classe")!);
  if (q) query = query.or(`nom.ilike.%${q}%,prenom.ilike.%${q}%,code_qr.ilike.%${q}%,email.ilike.%${q}%`);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  const response = NextResponse.json({ students: data ?? [], page, perPage, total: count ?? 0 });
  const authModule = await import("@/lib/auth");
  const authCheck = await authModule.requireAdmin(accessToken, refreshToken);
  if (authCheck.ok && authCheck.session) authModule.setSessionCookies(response, authCheck.session);
  return response;
}

export async function POST(request: NextRequest) {
  let entitlementsResult;
  try {
    entitlementsResult = await getEntitlements(request, "academic_write");
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) return handleEntitlementError(e);
    throw e;
  }

  const schoolId = entitlementsResult.schoolId;
  const accessToken = requestAccessToken(request)!;

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  const body = payload as Record<string, unknown>;
  const nom = validText(body.nom, 100) ? body.nom.trim() : "";
  const prenom = body.prenom === undefined || body.prenom === "" ? null : validText(body.prenom, 100) ? body.prenom.trim() : undefined;
  const classeId = typeof body.classe_id === "string" ? body.classe_id : "";
  const codeQr = body.code_qr === undefined || body.code_qr === "" ? `VC-${crypto.randomUUID().toUpperCase()}` : validText(body.code_qr, 64) ? body.code_qr.trim() : "";
  const email = body.email === undefined || body.email === "" ? null : typeof body.email === "string" && isValidEmailAddress(body.email.trim()) ? body.email.trim().toLowerCase() : undefined;
  const telephone = body.telephone === undefined || body.telephone === "" ? null : validText(body.telephone, 32) ? body.telephone.trim() : undefined;
  const isDemo = entitlementsResult.userRole === "dev" && body.is_demo === true;

  if (!nom || !UUID.test(classeId) || !codeQr || prenom === undefined || email === undefined || telephone === undefined) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = createServerSupabase(accessToken);
  const { data: classroom, error: classError } = await supabase.from("classes")
    .select("id,is_demo")
    .eq("id", classeId)
    .eq("school_id", schoolId)
    .is("archived_at", null)
    .maybeSingle();
  if (classError || !classroom || Boolean(classroom.is_demo) !== isDemo) {
    return NextResponse.json({ error: "classe_invalide" }, { status: 400 });
  }

  const { data, error } = await supabase.from("students").insert({
    school_id: schoolId,
    nom, prenom, code_qr: codeQr, classe_id: classeId, email, telephone, is_demo: isDemo,
  }).select("id,nom,prenom,code_qr,classe_id,email,telephone,photo_url,is_demo,created_at").single();
  if (error) return NextResponse.json({ error: error.code === "23505" ? "matricule_duplique" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });
  const response = NextResponse.json({ student: data }, { status: 201 });
  const authModule = await import("@/lib/auth");
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  const authCheck = await authModule.requireAdmin(accessToken, refreshToken);
  if (authCheck.ok && authCheck.session) authModule.setSessionCookies(response, authCheck.session);
  return response;
}