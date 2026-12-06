import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, createServerSupabase } from "@/lib/auth";
import { findScheduleConflict } from "@/lib/course-conflicts";
import { applyRateLimit } from "@/lib/rate-limit";
import { requireModuleAccess, type EntitlementError } from "@/lib/entitlements";
import { SchoolCapability } from "@/lib/school-permissions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DAY_NAMES = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];

function minutes(time: string): number {
  const [hours, mins] = time.split(":").map(Number);
  return hours * 60 + mins;
}

async function findConflict(
  supabase: ReturnType<typeof createServerSupabase>,
  course: { id?: string; school_id: string; classe_id: string; teacher_id?: string | null; enseignant?: string | null; salle?: string | null; jour_semaine: number; heure_debut: string; heure_fin: string; is_demo: boolean }
): Promise<string | null> {
  const { data, error } = await supabase.from("courses")
    .select("id,classe_id,teacher_id,enseignant,salle,heure_debut,heure_fin")
    .eq("jour_semaine", course.jour_semaine)
    .eq("school_id", course.school_id)
    .eq("is_demo", course.is_demo)
    .is("archived_at", null);
  if (error) return "vérification_conflits_indisponible";
  return findScheduleConflict(course, (data ?? []) as Array<{
    id: string; classe_id: string; teacher_id: string | null; enseignant: string | null; salle: string | null;
    heure_debut: string; heure_fin: string;
  }>);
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

  // Rate limiting : 60 requêtes/minute par IP pour la consultation des cours.
  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "api:courses" });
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
  const perPage = Math.max(1, Math.min(100, Number(params.get("perPage") ?? 50)));
  const qRaw = params.get("q") ?? "";
  // Validation stricte du paramètre q : seules les alphanumériques et espaces
  // sont autorisés. Aucun caractère spécial (guillemets, points, virgules,
  // caractères SQL) n'est permis, ce qui empêche toute injection SQL dans
  // la clause ilike. Les noms comportant des accents ou des hyphens peuvent
  // être recherchés avec leur version approximative (e.g. "O'Brien" -> "Obrien").
  if (!/^[a-zA-Z0-9\s]+$/.test(qRaw)) {
    return NextResponse.json({ error: "parametre_invalide" }, { status: 400 });
  }
  const q = qRaw.trim().slice(0, 80);

  let query = createServerSupabase(accessToken)
    .from("courses")
    .select("id,nom,classe_id,salle,jour_semaine,heure_debut,heure_fin,enseignant,teacher_id,archived_at,is_demo,classes(id,nom)", { count: "exact" })
    .eq("school_id", schoolId)
    .order("jour_semaine").order("heure_debut")
    .range((page - 1) * perPage, page * perPage - 1);
  query = query.eq("is_demo", includeDemo);
  query = archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  if (params.get("classe")) query = query.eq("classe_id", params.get("classe")!);
  if (params.get("jour") !== null && params.get("jour") !== "") {
    const day = Number(params.get("jour"));
    if (!Number.isInteger(day) || day < 0 || day > 6) return NextResponse.json({ error: "jour_invalide" }, { status: 400 });
    query = query.eq("jour_semaine", day);
  }
  if (q) query = query.or(`nom.ilike.%${q}%,enseignant.ilike.%${q}%`);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  const response = NextResponse.json({ courses: data ?? [], page, perPage, total: count ?? 0, jours: DAY_NAMES });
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
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  const body = payload as Record<string, unknown>;
  const nom = typeof body.nom === "string" ? body.nom.trim() : "";
  const classeId = typeof body.classe_id === "string" ? body.classe_id : "";
  const day = Number(body.jour_semaine);
  const heureDebut = typeof body.heure_debut === "string" ? body.heure_debut : "";
  const heureFin = typeof body.heure_fin === "string" ? body.heure_fin : "";
  const salle = body.salle === undefined || body.salle === "" ? null : typeof body.salle === "string" ? body.salle.trim() : undefined;
  const manualTeacher = body.enseignant === undefined || body.enseignant === "" ? null : typeof body.enseignant === "string" ? body.enseignant.trim() : undefined;
  const teacherId = body.teacher_id === undefined || body.teacher_id === null || body.teacher_id === ""
    ? null : typeof body.teacher_id === "string" && UUID.test(body.teacher_id) ? body.teacher_id : undefined;
  const isDemo = entitlementsResult.userRole === "dev" && body.is_demo === true;
  if (!nom || nom.length > 120 || !UUID.test(classeId) || !Number.isInteger(day) || day < 0 || day > 6 ||
      !TIME.test(heureDebut) || !TIME.test(heureFin) || minutes(heureDebut) >= minutes(heureFin) ||
      salle === undefined || (typeof salle === "string" && salle.length > 64) ||
      manualTeacher === undefined || (typeof manualTeacher === "string" && manualTeacher.length > 120) ||
      teacherId === undefined) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = createServerSupabase(accessToken);
  const { data: classroom } = await supabase.from("classes").select("id,is_demo")
    .eq("id", classeId).eq("school_id", schoolId).is("archived_at", null).maybeSingle();
  if (!classroom || Boolean(classroom.is_demo) !== isDemo) return NextResponse.json({ error: "classe_invalide" }, { status: 400 });

  let enseignant = manualTeacher;
  if (teacherId) {
    const { data: teacher, error: teacherError } = await supabase.from("teachers")
      .select("id,nom,prenom,is_demo,archived_at").eq("id", teacherId).eq("school_id", schoolId).maybeSingle();
    if (teacherError) return NextResponse.json({ error: "enseignant_indisponible" }, { status: 500 });
    if (!teacher || teacher.archived_at || Boolean(teacher.is_demo) !== isDemo) {
      return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });
    }
    enseignant = [teacher.prenom, teacher.nom].filter(Boolean).join(" ");
  }

  const conflict = await findConflict(supabase, {
    school_id: schoolId, classe_id: classeId, teacher_id: teacherId, enseignant, salle, jour_semaine: day,
    heure_debut: heureDebut, heure_fin: heureFin, is_demo: isDemo,
  });
  if (conflict) return NextResponse.json({ error: conflict }, { status: 409 });

  const { data, error } = await supabase.from("courses").insert({
    school_id: schoolId, nom, classe_id: classeId, jour_semaine: day, heure_debut: heureDebut, heure_fin: heureFin,
    salle, enseignant, teacher_id: teacherId, is_demo: isDemo,
  }).select("id,nom,classe_id,salle,jour_semaine,heure_debut,heure_fin,enseignant,teacher_id,is_demo,archived_at").single();
  if (error?.code === "23P01") return NextResponse.json({ error: "conflit_horaire_concurrent" }, { status: 409 });
  if (error) return NextResponse.json({ error: "creation_impossible" }, { status: 500 });
  const response = NextResponse.json({ course: data }, { status: 201 });
  const authModule = await import("@/lib/auth");
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  const authCheck = await authModule.requireAdmin(accessToken, refreshToken);
  if (authCheck.ok && authCheck.session) authModule.setSessionCookies(response, authCheck.session);
  return response;
}