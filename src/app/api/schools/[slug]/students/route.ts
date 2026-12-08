import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";
import { requireModuleAccess, type EntitlementError } from "@/lib/entitlements";
import { SchoolCapability } from "@/lib/school-permissions";

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

function handleEntitlementError(error: EntitlementError): NextResponse {
  return NextResponse.json(
    { error: error.message, details: error.details },
    { status: error.status }
  );
}

async function getSchoolStudentsEntitlements(request: NextRequest, slug: string, capability: SchoolCapability) {
  const accessToken = requestAccessToken(request);
  if (!accessToken) {
    const { EntitlementError } = await import("@/lib/entitlements");
    throw new EntitlementError("session_requise", 401, {});
  }
  try {
    // First resolve school access
    const { resolveSchoolAccess } = await import("@/lib/school-access");
    const auth = await resolveSchoolAccess(accessToken, slug, request.cookies.get(REFRESH_COOKIE)?.value);
    if (!auth.ok) {
      const { EntitlementError } = await import("@/lib/entitlements");
      throw new EntitlementError(auth.error, auth.status, {});
    }

    // Then check entitlements
    const entitlements = await requireModuleAccess(accessToken, {
      requiredModule: "academic",
      requiredCapability: capability,
      expectedSchoolId: auth.access.school.id,
    });

    // Combine the results
    return {
      ...entitlements,
      access: auth.access,
    };
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) throw e;
    const { EntitlementError } = await import("@/lib/entitlements");
    throw new EntitlementError("verification_entitlements_echouee", 500, {});
  }
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  let entitlementsResult;
  try {
    entitlementsResult = await getSchoolStudentsEntitlements(request, slug, "academic_read");
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) return handleEntitlementError(e);
    throw e;
  }

  const { access } = entitlementsResult;
  if (!["director", "admin", "registrar", "teacher"].includes(access.role)) {
    return NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 });
  }
  if (access.role === "teacher" && request.nextUrl.searchParams.get("archived") === "1") {
    return NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:students:list" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const pageValue = Number(params.get("page") ?? 1);
  const perPageValue = Number(params.get("perPage") ?? 25);
  if (!Number.isSafeInteger(pageValue) || pageValue < 1 ||
      !Number.isSafeInteger(perPageValue) || perPageValue < 1) {
    return NextResponse.json({ error: "pagination_invalide" }, { status: 400 });
  }
  const page = pageValue;
  const perPage = Math.min(100, perPageValue);
  const q = (params.get("q") ?? "").trim().slice(0, 80);
  if (q && !/^[\p{L}\p{M}0-9 .'-]+$/u.test(q)) {
    return NextResponse.json({ error: "parametre_invalide" }, { status: 400 });
  }

  const columns = access.role === "teacher"
    ? "id,nom,prenom,matricule,code_qr,classe_id,created_at"
    : "id,nom,prenom,matricule,code_qr,classe_id,email,telephone,photo_url,archived_at,created_at";
  let query = access.supabase.from("students")
    .select(columns, { count: "exact" })
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .order("nom")
    .range((page - 1) * perPage, page * perPage - 1);
  query = params.get("archived") === "1" ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  if (params.get("classe") && UUID.test(params.get("classe")!)) query = query.eq("classe_id", params.get("classe")!);
  if (q) query = query.or(`nom.ilike.%${q}%,prenom.ilike.%${q}%,matricule.ilike.%${q}%`);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  const response = NextResponse.json({ students: data ?? [], page, perPage, total: count ?? 0 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  let entitlementsResult;
  try {
    entitlementsResult = await getSchoolStudentsEntitlements(request, slug, "academic_write");
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) return handleEntitlementError(e);
    throw e;
  }

  const { access } = entitlementsResult;
  if (!roleCanAccess(access.role, "academic_write")) {
    return NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 });
  }
  const rateLimit = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:students:create" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const nom = text(body.nom, 100) ? body.nom.trim() : "";
  const prenom = body.prenom === undefined || body.prenom === null || body.prenom === "" ? null : text(body.prenom, 100) ? body.prenom.trim() : undefined;
  const classeId = typeof body.classe_id === "string" ? body.classe_id : "";
  // Matricule and QR token are generated atomically by the database trigger.
  // Any legacy client-supplied code_qr value is intentionally ignored.
  const email = body.email === undefined || body.email === null || body.email === "" ? null
    : typeof body.email === "string" && isValidEmailAddress(body.email.trim()) ? body.email.trim().toLowerCase() : undefined;
  const telephone = body.telephone === undefined || body.telephone === null || body.telephone === "" ? null
    : text(body.telephone, 32) ? body.telephone.trim() : undefined;

  if (!nom || !UUID.test(classeId) || prenom === undefined || email === undefined || telephone === undefined) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const { data: classroom, error: classError } = await access.supabase.from("classes")
    .select("id")
    .eq("id", classeId)
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .maybeSingle();
  if (classError || !classroom) return NextResponse.json({ error: "classe_invalide" }, { status: 400 });

  const { data, error } = await access.supabase.from("students").insert({
    school_id: access.school.id,
    nom,
    prenom,
    classe_id: classeId,
    email,
    telephone,
    is_demo: access.school.is_demo,
  }).select("id,nom,prenom,matricule,code_qr,classe_id,email,telephone,photo_url,is_demo,created_at").single();
  if (error) {
    return NextResponse.json({
      error: error.code === "23505" ? "identifiant_duplique" : "creation_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }

  const response = NextResponse.json({ student: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
