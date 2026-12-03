import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EC_CODE = /^[A-Z]{2,8}-\d+-\d+$/;
const EVAL_TYPES = new Set(["examen_terminal", "controle_continu", "projet", "memoire", "stage", "oral"]);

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

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:ecs" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const ueId = params.get("ue_id");
  if (!UUID.test(ueId ?? "")) {
    return NextResponse.json({ error: "ue_requise" }, { status: 400 });
  }

  const supabase = access.supabase;
  const { data, error } = await supabase.from("ecs")
    .select("id,ue_id,code,name,credits,volume_horaire_cm,volume_horaire_td,volume_horaire_tp,teacher_id,salle_id,evaluation_type,created_at")
    .eq("ue_id", ueId)
    .order("code");

  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ ecs: data ?? [] });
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

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:ecs:create" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const ue_id = typeof body.ue_id === "string" ? body.ue_id : "";
  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const credits = Number(body.credits);
  const volume_horaire_cm = typeof body.volume_horaire_cm === "number" ? body.volume_horaire_cm : 0;
  const volume_horaire_td = typeof body.volume_horaire_td === "number" ? body.volume_horaire_td : 0;
  const volume_horaire_tp = typeof body.volume_horaire_tp === "number" ? body.volume_horaire_tp : 0;
  const teacher_id = body.teacher_id === undefined || body.teacher_id === "" ? null : typeof body.teacher_id === "string" ? body.teacher_id : null;
  const salle_id = body.salle_id === undefined || body.salle_id === "" ? null : typeof body.salle_id === "string" ? body.salle_id : null;
  const evaluation_type = body.evaluation_type === undefined || body.evaluation_type === "" ? null : typeof body.evaluation_type === "string" ? body.evaluation_type : null;

  if (!UUID.test(ue_id) || !EC_CODE.test(code) || !name || name.length > 160 ||
      !Number.isInteger(credits) || credits < 1 || credits > 30 ||
      !Number.isInteger(volume_horaire_cm) || volume_horaire_cm < 0 ||
      !Number.isInteger(volume_horaire_td) || volume_horaire_td < 0 ||
      !Number.isInteger(volume_horaire_tp) || volume_horaire_tp < 0 ||
      teacher_id !== null && !UUID.test(teacher_id) ||
      salle_id !== null && !UUID.test(salle_id) ||
      evaluation_type !== null && !EVAL_TYPES.has(evaluation_type)) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = access.supabase;
  const [{ data: ue, error: ueError }] = await Promise.all([
    supabase.from("ues").select("id").eq("id", ue_id).maybeSingle(),
  ]);
  if (ueError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!ue) return NextResponse.json({ error: "ue_introuvable" }, { status: 404 });

  if (teacher_id) {
    const { data: teacher, error: teacherError } = await supabase.from("teachers")
      .select("id").eq("id", teacher_id).eq("school_id", access.school.id).maybeSingle();
    if (teacherError) return NextResponse.json({ error: "enseignant_indisponible" }, { status: 500 });
    if (!teacher) return NextResponse.json({ error: "enseignant_introuvable" }, { status: 404 });
  }
  if (salle_id) {
    const { data: room, error: roomError } = await supabase.from("classes")
      .select("id").eq("id", salle_id).eq("school_id", access.school.id).maybeSingle();
    if (roomError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
    if (!room) return NextResponse.json({ error: "salle_introuvable" }, { status: 404 });
  }

  const { data, error } = await supabase.from("ecs").insert({
    ue_id,
    code,
    name,
    credits,
    volume_horaire_cm,
    volume_horaire_td,
    volume_horaire_tp,
    teacher_id,
    salle_id,
    evaluation_type,
  }).select("id,ue_id,code,name,credits,volume_horaire_cm,volume_horaire_td,volume_horaire_tp,teacher_id,salle_id,evaluation_type,created_at").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "ec_deja_existant" : "creation_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ ec: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}