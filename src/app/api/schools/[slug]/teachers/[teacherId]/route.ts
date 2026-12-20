import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

type Context = { params: Promise<{ slug: string; teacherId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest, context: Context) {
  const { slug, teacherId } = await context.params;
  if (!UUID.test(teacherId)) return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });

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
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlementCheck.ok) return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });

  const columns = access.role === "registrar" ? "id,nom,prenom" : "id,nom,prenom,email,telephone,hourly_rate_gnf,archived_at,is_demo,created_at";
  const { data, error } = await access.supabase.from("teachers")
    .select(columns).eq("id", teacherId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).maybeSingle();
  if (error) return NextResponse.json({ error: "enseignant_indisponible" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "enseignant_introuvable" }, { status: 404 });

  const response = NextResponse.json({ teacher: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, teacherId } = await context.params;
  if (!UUID.test(teacherId)) return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });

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
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlementCheck.ok) return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });

  const rateLimit = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:teachers:patch" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;

  const { data: current, error: currentError } = await access.supabase.from("teachers")
    .select("id,nom,prenom,email,telephone,hourly_rate_gnf,archived_at,is_demo")
    .eq("id", teacherId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).maybeSingle();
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

  const { data, error } = await access.supabase.from("teachers").update(changes)
    .eq("id", teacherId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo)
    .select("id,nom,prenom,email,telephone,hourly_rate_gnf,archived_at,is_demo,created_at").single();
  if (error) {
    const duplicateEmail = error.code === "23505";
    return NextResponse.json({ error: duplicateEmail ? "email_enseignant_duplique" : "modification_enseignant_impossible" }, { status: duplicateEmail ? 409 : 500 });
  }
  const response = NextResponse.json({ teacher: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
