import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { findScheduleConflict } from "@/lib/course-conflicts";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";
import { emitNotificationFromServer } from "@/lib/notification-outbox-server";

type Context = { params: Promise<{ slug: string; courseId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

// Notification best-effort (#584) : un changement d'horaire émet
// schedule.changed dans l'outbox, sans bloquer l'opération.
async function notifyScheduleChanged(access: { school: { id: string; slug: string }; userId: string }, courseId: string, kind: string) {
  try {
    await emitNotificationFromServer({
      schoolId: access.school.id,
      schoolSlug: access.school.slug,
      recipientUserId: access.userId,
      event: {
        event_code: "schedule.changed",
        dedupe_key: `schedule:${kind}:${courseId}:${Date.now()}`,
        payload: { reference: courseId, change: kind },
        action_path: `/${access.school.slug}/timetable`,
      },
    });
  } catch {
    // best-effort
  }
}

async function authorize(request: NextRequest, slug: string) {
  const result = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!result.ok) return { response: NextResponse.json({ error: result.error }, { status: result.status }) };
  if (!roleCanAccess(result.access.role, "academic_write")) {
    return { response: NextResponse.json({ error: "permission_cours_requise" }, { status: 403 }) };
  }
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(result.access, "academic");
  if (!entitlementCheck.ok) return { response: NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status }) };
  return { access: result.access };
}

export async function GET(request: NextRequest, context: Context) {
  const { slug, courseId } = await context.params;
  if (!UUID.test(courseId)) return NextResponse.json({ error: "cours_invalide" }, { status: 400 });
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  const { data, error } = await access.supabase.from("courses")
    .select("id,nom,classe_id,salle,jour_semaine,heure_debut,heure_fin,enseignant,teacher_id,archived_at,is_demo,created_at")
    .eq("id", courseId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).maybeSingle();
  if (error) return NextResponse.json({ error: "cours_indisponible" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "cours_introuvable" }, { status: 404 });

  const response = NextResponse.json({ course: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, courseId } = await context.params;
  if (!UUID.test(courseId)) return NextResponse.json({ error: "cours_invalide" }, { status: 400 });
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  const rateLimit = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:courses:patch" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  const body = payload as Record<string, unknown>;

  const { data: current, error: currentError } = await access.supabase.from("courses")
    .select("id,classe_id,nom,salle,enseignant,teacher_id,jour_semaine,heure_debut,heure_fin,is_demo")
    .eq("id", courseId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).maybeSingle();
  if (currentError || !current) return NextResponse.json({ error: "cours_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};
  const nom = body.nom === undefined ? current.nom : typeof body.nom === "string" ? body.nom.trim() : "";
  const classeId = body.classe_id === undefined ? current.classe_id : typeof body.classe_id === "string" ? body.classe_id : "";
  const day = body.jour_semaine === undefined ? current.jour_semaine : Number(body.jour_semaine);
  const start = body.heure_debut === undefined ? String(current.heure_debut).slice(0, 5) : typeof body.heure_debut === "string" ? body.heure_debut : "";
  const end = body.heure_fin === undefined ? String(current.heure_fin).slice(0, 5) : typeof body.heure_fin === "string" ? body.heure_fin : "";
  const salle = body.salle === undefined ? current.salle : typeof body.salle === "string" ? body.salle.trim() || null : null;
  const manualTeacher = body.enseignant === undefined ? current.enseignant : typeof body.enseignant === "string" ? body.enseignant.trim() || null : null;
  const teacherId = body.teacher_id === undefined ? current.teacher_id
    : body.teacher_id === null || body.teacher_id === "" ? null
      : typeof body.teacher_id === "string" && UUID.test(body.teacher_id) ? body.teacher_id : undefined;

  if (!nom || nom.length > 120 || !UUID.test(classeId) || !Number.isInteger(day) || day < 0 || day > 6 ||
      !TIME.test(start) || !TIME.test(end) || toMinutes(start) >= toMinutes(end) ||
      (salle && salle.length > 64) || (manualTeacher && manualTeacher.length > 120) ||
      teacherId === undefined) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }
  if (body.archived !== undefined) {
    if (typeof body.archived !== "boolean") return NextResponse.json({ error: "statut_invalide" }, { status: 400 });
    changes.archived_at = body.archived ? new Date().toISOString() : null;
  }
  const { data: classroom } = await access.supabase.from("classes").select("is_demo").eq("id", classeId).eq("school_id", access.school.id).is("archived_at", null).maybeSingle();
  if (!classroom || Boolean(classroom.is_demo) !== Boolean(current.is_demo)) return NextResponse.json({ error: "classe_invalide" }, { status: 400 });

  let enseignant = manualTeacher;
  if (teacherId) {
    const { data: teacher, error: teacherError } = await access.supabase.from("teachers")
      .select("id,nom,prenom,is_demo,archived_at").eq("id", teacherId).eq("school_id", access.school.id).maybeSingle();
    if (teacherError) return NextResponse.json({ error: "enseignant_indisponible" }, { status: 500 });
    if (!teacher || teacher.archived_at || Boolean(teacher.is_demo) !== Boolean(current.is_demo)) {
      return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });
    }
    enseignant = [teacher.prenom, teacher.nom].filter(Boolean).join(" ");
  }

  if (body.archived !== true) {
    const { data: conflicts, error: conflictError } = await access.supabase.from("courses")
      .select("id,classe_id,teacher_id,enseignant,salle,heure_debut,heure_fin")
      .eq("jour_semaine", day).eq("is_demo", current.is_demo).eq("school_id", access.school.id).is("archived_at", null);
    if (conflictError) return NextResponse.json({ error: "verification_conflits_indisponible" }, { status: 500 });
    const conflict = findScheduleConflict({
      id: courseId, classe_id: classeId, teacher_id: teacherId, enseignant, salle, heure_debut: start, heure_fin: end,
    }, (conflicts ?? []) as Array<{
      id: string; classe_id: string; teacher_id: string | null; enseignant: string | null; salle: string | null;
      heure_debut: string; heure_fin: string;
    }>);
    if (conflict) return NextResponse.json({ error: conflict }, { status: 409 });
  }

  changes.nom = nom;
  changes.classe_id = classeId;
  changes.jour_semaine = day;
  changes.heure_debut = start;
  changes.heure_fin = end;
  changes.salle = salle;
  changes.enseignant = enseignant;
  changes.teacher_id = teacherId;
  changes.updated_at = new Date().toISOString();
  const { data, error } = await access.supabase.from("courses").update(changes).eq("id", courseId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo)
    .select("id,nom,classe_id,salle,jour_semaine,heure_debut,heure_fin,enseignant,teacher_id,archived_at,is_demo").single();
  if (error?.code === "23P01") return NextResponse.json({ error: "conflit_horaire_concurrent" }, { status: 409 });
  if (error) return NextResponse.json({ error: "modification_impossible" }, { status: 500 });
  await notifyScheduleChanged(access, courseId, body.archived === true ? "archived" : "updated");
  const response = NextResponse.json({ course: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, courseId } = await context.params;
  if (!UUID.test(courseId)) return NextResponse.json({ error: "cours_invalide" }, { status: 400 });
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  const rateLimit = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:courses:delete" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "confirmation_requise" }, { status: 400 }); }
  if (!body || typeof body !== "object" || (body as { confirmation?: unknown }).confirmation !== "SUPPRIMER DEFINITIVEMENT") {
    return NextResponse.json({ error: "confirmation_requise" }, { status: 400 });
  }

  const { count, error: activitiesError } = await access.supabase.from("teacher_activities")
    .select("id", { count: "exact", head: true }).eq("course_id", courseId).eq("school_id", access.school.id);
  if (activitiesError) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });
  if ((count ?? 0) > 0) {
    return NextResponse.json({ error: "cours_avec_activites_enseignant" }, { status: 409 });
  }

  const { error } = await access.supabase.from("courses").delete().eq("id", courseId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo);
  if (error?.code === "23503") return NextResponse.json({ error: "cours_avec_activites_enseignant" }, { status: 409 });
  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });
  await notifyScheduleChanged(access, courseId, "deleted");

  const response = NextResponse.json({ ok: true, history_deleted: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
