import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { findScheduleConflict } from "@/lib/course-conflicts";
import { applyRateLimit } from "@/lib/rate-limit";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (!["director", "admin", "registrar", "teacher"].includes(auth.access.role)) {
    return NextResponse.json({ error: "permission_cours_requise" }, { status: 403 });
  }

  // Vérifier l'entitlement pour le module academic
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(auth.access, "academic");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const params = request.nextUrl.searchParams;
  const classId = params.get("classe");
  if (classId && !UUID.test(classId)) return NextResponse.json({ error: "classe_invalide" }, { status: 400 });

  let query = auth.access.supabase.from("courses")
    .select("id,nom,classe_id,salle,jour_semaine,heure_debut,heure_fin,enseignant,teacher_id,is_demo,created_at")
    .eq("school_id", auth.access.school.id)
    .eq("is_demo", auth.access.school.is_demo)
    .is("archived_at", null)
    .order("jour_semaine").order("heure_debut")
    .limit(500);
  if (classId) query = query.eq("classe_id", classId);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "cours_indisponibles" }, { status: 500 });

  const response = NextResponse.json({ courses: data ?? [] });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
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
    return NextResponse.json({ error: "permission_cours_requise" }, { status: 403 });
  }

  // Vérifier l'entitlement pour le module academic
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rateLimit = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:courses:create" });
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
    classe_id?: unknown;
    jour_semaine?: unknown;
    heure_debut?: unknown;
    heure_fin?: unknown;
    salle?: unknown;
    enseignant?: unknown;
    teacher_id?: unknown;
  };
  const nom = typeof body.nom === "string" ? body.nom.trim() : "";
  const classId = typeof body.classe_id === "string" ? body.classe_id : "";
  const day = body.jour_semaine;
  const start = typeof body.heure_debut === "string" ? body.heure_debut : "";
  const end = typeof body.heure_fin === "string" ? body.heure_fin : "";
  const room = body.salle === undefined || body.salle === null || body.salle === ""
    ? null : typeof body.salle === "string" ? body.salle.trim() : undefined;
  const manualTeacher = body.enseignant === undefined || body.enseignant === null || body.enseignant === ""
    ? null : typeof body.enseignant === "string" ? body.enseignant.trim() : undefined;
  const teacherId = body.teacher_id === undefined || body.teacher_id === null || body.teacher_id === ""
    ? null : typeof body.teacher_id === "string" && UUID.test(body.teacher_id) ? body.teacher_id : undefined;

  if (!nom || nom.length > 120 || !UUID.test(classId) ||
      typeof day !== "number" || !Number.isInteger(day) || day < 0 || day > 6 ||
      !TIME.test(start) || !TIME.test(end) || minutes(start) >= minutes(end) ||
      room === undefined || (room && room.length > 64) ||
      manualTeacher === undefined || (manualTeacher && manualTeacher.length > 120) ||
      teacherId === undefined) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const { data: classroom, error: classError } = await access.supabase.from("classes")
    .select("id")
    .eq("id", classId)
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .maybeSingle();
  if (classError || !classroom) return NextResponse.json({ error: "classe_invalide" }, { status: 400 });

  let teacherName = manualTeacher;
  if (teacherId) {
    const { data: teacher, error: teacherError } = await access.supabase.from("teachers")
      .select("id,nom,prenom")
      .eq("id", teacherId)
      .eq("school_id", access.school.id)
      .eq("is_demo", access.school.is_demo)
      .is("archived_at", null)
      .maybeSingle();
    if (teacherError) return NextResponse.json({ error: "enseignant_indisponible" }, { status: 500 });
    if (!teacher) return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });
    teacherName = [teacher.prenom, teacher.nom].filter(Boolean).join(" ");
  }

  const { data: existing, error: conflictReadError } = await access.supabase.from("courses")
    .select("id,classe_id,teacher_id,enseignant,salle,heure_debut,heure_fin")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .eq("jour_semaine", day)
    .is("archived_at", null);
  if (conflictReadError) return NextResponse.json({ error: "verification_conflits_indisponible" }, { status: 500 });

  const conflict = findScheduleConflict({
    classe_id: classId,
    teacher_id: teacherId,
    enseignant: teacherName,
    salle: room,
    heure_debut: start,
    heure_fin: end,
  }, (existing ?? []) as Array<{
    id: string; classe_id: string; teacher_id: string | null; enseignant: string | null;
    salle: string | null; heure_debut: string; heure_fin: string;
  }>);
  if (conflict) return NextResponse.json({ error: "conflit_horaire", detail: conflict }, { status: 409 });

  const { data, error } = await access.supabase.from("courses").insert({
    school_id: access.school.id,
    nom,
    classe_id: classId,
    jour_semaine: day,
    heure_debut: start,
    heure_fin: end,
    salle: room,
    enseignant: teacherName,
    teacher_id: teacherId,
    is_demo: access.school.is_demo,
  }).select("id,nom,classe_id,salle,jour_semaine,heure_debut,heure_fin,enseignant,teacher_id,is_demo").single();

  if (error?.code === "23P01") return NextResponse.json({ error: "conflit_horaire_concurrent" }, { status: 409 });
  if (error) return NextResponse.json({ error: "creation_cours_impossible" }, { status: 500 });

  const response = NextResponse.json({ course: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
