import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_read")) {
    return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:curriculum-versions" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const programId = params.get("program_id");
  if (!UUID.test(programId ?? "")) {
    return NextResponse.json({ error: "programme_requis" }, { status: 400 });
  }

  const supabase = access.supabase;
  const { data, error } = await supabase.from("curriculum_versions")
    .select("id,program_id,version,academic_year_id,effective_from,effective_to,total_credits,is_published,created_at")
    .eq("program_id", programId)
    .order("effective_from", { ascending: false });

  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ curriculum_versions: data ?? [] });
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
  if (!roleCanAccess(access.role, "academic_write")) {
    return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:curriculum-versions:create" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const program_id = typeof body.program_id === "string" ? body.program_id : "";
  const version = typeof body.version === "string" ? body.version.trim() : "";
  const academic_year_id = typeof body.academic_year_id === "string" ? body.academic_year_id : "";
  const effective_from = typeof body.effective_from === "string" ? body.effective_from : "";
  const effective_to = body.effective_to === undefined || body.effective_to === "" ? null : typeof body.effective_to === "string" ? body.effective_to : null;
  const total_credits = body.total_credits === undefined || body.total_credits === null || body.total_credits === ""
    ? null : Number(body.total_credits);
  const is_published = body.is_published === true;

  if (!UUID.test(program_id) || !version || !UUID.test(academic_year_id) || !effective_from) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }
  if (total_credits !== null && (!Number.isInteger(total_credits) || total_credits < 0 || total_credits > 2000)) {
    return NextResponse.json({ error: "credits_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  const { data: prog, error: progError } = await supabase.from("programs")
    .select("id").eq("id", program_id).eq("school_id", access.school.id).maybeSingle();
  if (progError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!prog) return NextResponse.json({ error: "programme_introuvable" }, { status: 404 });

  const { data, error } = await supabase.from("curriculum_versions").insert({
    program_id,
    version,
    academic_year_id,
    effective_from,
    effective_to,
    total_credits,
    is_published,
  }).select("id,program_id,version,academic_year_id,effective_from,effective_to,total_credits,is_published,created_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "version_deja_existante" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ curriculum_version: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}