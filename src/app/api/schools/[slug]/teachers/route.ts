import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

type Context = { params: Promise<{ slug: string }> };

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!["director", "admin", "registrar"].includes(access.role)) {
    return NextResponse.json({ error: "permission_enseignants_requise" }, { status: 403 });
  }

  // Vérifier l'entitlement pour le module academic
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const columns = access.role === "registrar"
    ? "id,nom,prenom"
    : "id,nom,prenom,email,telephone,hourly_rate_gnf,archived_at,is_demo,created_at";
  const { data, error } = await access.supabase.from("teachers")
    .select(columns)
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .order("nom").order("prenom");
  if (error) return NextResponse.json({ error: "enseignants_indisponibles" }, { status: 500 });
  const response = NextResponse.json({ teachers: data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!["director", "admin"].includes(access.role)) {
    return NextResponse.json({ error: "permission_enseignants_requise" }, { status: 403 });
  }

  // Vérifier l'entitlement pour le module academic
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rateLimit = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:teachers:create" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as {
    nom?: unknown;
    prenom?: unknown;
    email?: unknown;
    telephone?: unknown;
    hourly_rate_gnf?: unknown;
  };
  const nom = text(body.nom, 100) ? body.nom.trim() : "";
  const prenom = body.prenom === undefined || body.prenom === null || body.prenom === ""
    ? null : text(body.prenom, 100) ? body.prenom.trim() : undefined;
  const email = body.email === undefined || body.email === null || body.email === ""
    ? null : typeof body.email === "string" && isValidEmailAddress(body.email.trim()) ? body.email.trim().toLowerCase() : undefined;
  const telephone = body.telephone === undefined || body.telephone === null || body.telephone === ""
    ? null : text(body.telephone, 32) ? body.telephone.trim() : undefined;
  const rate = body.hourly_rate_gnf;

  if (!nom || prenom === undefined || email === undefined || telephone === undefined ||
      typeof rate !== "number" || !Number.isSafeInteger(rate) || rate < 0 || rate > 1_000_000_000) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const { data, error } = await access.supabase.from("teachers").insert({
    school_id: access.school.id,
    nom,
    prenom,
    email,
    telephone,
    hourly_rate_gnf: rate,
    is_demo: access.school.is_demo,
  }).select("id,nom,prenom,email,telephone,hourly_rate_gnf,is_demo,created_at").single();

  if (error) {
    return NextResponse.json({
      error: error.code === "23505" ? "email_enseignant_duplique" : "creation_enseignant_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }

  const response = NextResponse.json({ teacher: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
