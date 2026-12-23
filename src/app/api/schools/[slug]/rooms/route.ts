import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

type Context = { params: Promise<{ slug: string }> };

function missingTable(code: string | undefined) {
  return code === "42P01" || code === "PGRST205";
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (!roleCanAccess(auth.access.role, "academic_read")) {
    return NextResponse.json({ error: "permission_requise" }, { status: 403 });
  }
  const entitlement = await requireModuleAccessFromSchoolAccess(auth.access, "academic");
  if (!entitlement.ok) return NextResponse.json({ error: entitlement.error }, { status: entitlement.status });

  const { data, error } = await auth.access.supabase
    .from("rooms")
    .select("id,name,capacity,location,is_demo,created_at")
    .eq("school_id", auth.access.school.id)
    .eq("is_demo", auth.access.school.is_demo)
    .is("archived_at", null)
    .order("name")
    .limit(500);
  if (error) {
    return NextResponse.json(
      { error: missingTable(error.code) ? "fonctionnalite_non_deployee" : "salles_indisponibles" },
      { status: missingTable(error.code) ? 503 : 500 }
    );
  }
  const response = NextResponse.json({ rooms: data ?? [] });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (!roleCanAccess(auth.access.role, "academic_write")) {
    return NextResponse.json({ error: "permission_requise" }, { status: 403 });
  }
  const entitlement = await requireModuleAccessFromSchoolAccess(auth.access, "academic");
  if (!entitlement.ok) return NextResponse.json({ error: entitlement.error }, { status: entitlement.status });
  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:rooms:create" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as { name?: unknown; capacity?: unknown; location?: unknown };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const capacity = body.capacity === undefined || body.capacity === null || body.capacity === ""
    ? null : typeof body.capacity === "number" && Number.isInteger(body.capacity) && body.capacity > 0 ? body.capacity : NaN;
  const location = body.location === undefined || body.location === null || body.location === ""
    ? null : typeof body.location === "string" ? body.location.trim() : undefined;
  if (!name || name.length > 80 || Number.isNaN(capacity) || location === undefined || (location && location.length > 120)) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const { data, error } = await auth.access.supabase.from("rooms").insert({
    school_id: auth.access.school.id,
    name,
    capacity,
    location,
    is_demo: auth.access.school.is_demo,
  }).select("id,name,capacity,location,is_demo,created_at").single();
  if (error) {
    const status = missingTable(error.code) ? 503 : error.code === "23505" ? 409 : 500;
    const msg = missingTable(error.code) ? "fonctionnalite_non_deployee" : error.code === "23505" ? "salle_deja_existante" : "creation_salle_impossible";
    return NextResponse.json({ error: msg }, { status });
  }
  const response = NextResponse.json({ room: data }, { status: 201 });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
  return response;
}
