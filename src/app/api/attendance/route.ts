import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, createServerSupabase } from "@/lib/auth";
import { dayWindow, isIsoDate, weekdayOfIso } from "@/lib/dashboard";
import { applyRateLimit } from "@/lib/rate-limit";
import { schoolInstant } from "@/lib/time";
import { requireModuleAccess, type EntitlementError } from "@/lib/entitlements";
import { SchoolCapability } from "@/lib/school-permissions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const STATUSES = new Set(["present", "absent", "retard"]);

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

  // Rate limiting : 60 requetes/minute par IP pour la consultation des présences.
  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "api:attendance" });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "trop_de_requetes", retryAfter: Math.ceil((rl.resetAt - Date.now()) / 1000) },
      { status: 429, headers: { "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)) } }
    );
  }

  const schoolId = entitlementsResult.schoolId;
  const accessToken = requestAccessToken(request)!;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  const supabase = createServerSupabase(accessToken);

  const params = request.nextUrl.searchParams;
  const date = params.get("date") ?? schoolInstant().jour;
  if (!isIsoDate(date)) return NextResponse.json({ error: "date_invalide" }, { status: 400 });
  const page = Math.max(1, Number(params.get("page") ?? 1));
  const perPage = Math.max(1, Math.min(100, Number(params.get("perPage") ?? 50)));
  const qRaw = params.get("q") ?? "";
  // Validation stricte du paramètre q : seules les alphanumeriques et espaces
  // sont autorises. Aucun caractere special (guillemets, points, virgules,
  // caracteres SQL) n'est accepte, ce qui empche toute injection SQL dans
  // la clause ilike. Les noms comportant des accents ou des hyphens peuvent
  // etre recherches avec leur version approximative (e.g. "O'Brien" -> "Obrien").
  if (!/^[a-zA-Z0-9 ]+$/.test(qRaw)) {
    return NextResponse.json({ error: "parametre_invalide" }, { status: 400 });
  }
  const q = qRaw.trim().slice(0, 80);
  const { startAt, endAt } = dayWindow(date);
  const includeDemo = entitlementsResult.userRole === "dev" && params.get("demo") === "1";
  let query = supabase.from("attendance").select(
    "id,student_id,course_id,scanned_at,statut,source,motif,updated_by,students!inner(id,nom,prenom,code_qr,classe_id,is_demo),courses!inner(id,nom,classe_id,salle)",
    { count: "exact" }
  ).eq("school_id", schoolId)
    .gte("scanned_at", startAt).lt("scanned_at", endAt).order("scanned_at", { ascending: false })
    .range((page - 1) * perPage, page * perPage - 1);
  query = query.eq("students.is_demo", includeDemo);
  if (params.get("classe")) query = query.eq("students.classe_id", params.get("classe")!);
  if (params.get("cours")) query = query.eq("course_id", params.get("cours")!);
  if (q) query = query.or(`nom.ilike.%${q}%,code_qr.ilike.%${q}%`, { foreignTable: "students" });
  if (params.get("statut") && STATUSES.has(params.get("statut")!)) query = query.eq("statut", params.get("statut")!);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  const response = NextResponse.json({ attendances: data ?? [], date, page, perPage, total: count ?? 0 });
  // Set session cookies if they were refreshed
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
  const studentId = typeof body.student_id === "string" ? body.student_id : "";
  const courseId = typeof body.course_id === "string" ? body.course_id : "";
  const date = typeof body.date === "string" ? body.date : "";
  const time = typeof body.heure === "string" ? body.heure : "";
  const status = typeof body.statut === "string" ? body.statut : "";
  const reason = typeof body.motif === "string" ? body.motif.trim() : "";
  if (!UUID.test(studentId) || !UUID.test(courseId) || !isIsoDate(date) || !TIME.test(time) ||
      !STATUSES.has(status) || reason.length < 3 || reason.length > 500) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = createServerSupabase(accessToken);
  const [{ data: student, error: studentError }, { data: course, error: courseError }] = await Promise.all([
    supabase.from("students").select("id,classe_id,is_demo").eq("id", studentId).eq("school_id", schoolId).is("archived_at", null).maybeSingle(),
    supabase.from("courses").select("id,classe_id,is_demo,jour_semaine").eq("id", courseId).eq("school_id", schoolId).is("archived_at", null).maybeSingle(),
  ]);
  if (studentError || courseError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!student || !course || student.classe_id !== course.classe_id || Boolean(student.is_demo) !== Boolean(course.is_demo) || course.jour_semaine !== weekdayOfIso(date)) {
    return NextResponse.json({ error: "contexte_academique_invalide" }, { status: 400 });
  }

  // Conakry is UTC+0; this timestamp preserves the selected school date and time.
  const scannedAt = new Date(`${date}T${time}:00.000Z`).toISOString();
  const { data, error } = await supabase.from("attendance").insert({
    school_id: schoolId,
    student_id: studentId,
    course_id: courseId,
    scanned_at: scannedAt,
    statut: status,
    source: "manual",
    motif: reason,
    updated_by: entitlementsResult.userId,
  }).select("id,student_id,course_id,scanned_at,statut,source,motif").single();
  if (error) return NextResponse.json({ error: error.code === "23505" ? "presence_deja_enregistree" : "enregistrement_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  const response = NextResponse.json({ attendance: data }, { status: 201 });
  // Set session cookies if they were refreshed
  const authModule = await import("@/lib/auth");
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  const authCheck = await authModule.requireAdmin(accessToken, refreshToken);
  if (authCheck.ok && authCheck.session) authModule.setSessionCookies(response, authCheck.session);
  return response;
}