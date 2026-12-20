import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { findScheduleConflict } from "@/lib/course-conflicts";
import { applyRateLimit } from "@/lib/rate-limit";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";
import { emitNotificationFromServer } from "@/lib/notification-outbox-server";

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));

async function notify(access: { school: { id: string; slug: string }; userId: string }, courseId: string, kind: string) {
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

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "parametre_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_requise" }, { status: 403 });
  const entitlement = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlement.ok) return NextResponse.json({ error: entitlement.error }, { status: entitlement.status });
  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:courses:update" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  const body = payload as Record<string, unknown>;

  const { data: current, error: currentError } = await access.supabase.from("courses")
    .select("id,nom,classe_id,salle,jour_semaine,heure_debut,heure_fin,enseignant,teacher_id")
    .eq("id", id).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).is("archived_at", null).maybeSingle();
  if (currentError) return NextResponse.json({ error: "cours_indisponible" }, { status: 500 });
  if (!current) return NextResponse.json({ error: "cours_introuvable" }, { status: 404 });

  const nom = typeof body.nom === "string" ? body.nom.trim() : current.nom;
  const day = typeof body.jour_semaine === "number" ? body.jour_semaine : current.jour_semaine;
  const start = typeof body.heure_debut === "string" ? body.heure_debut : String(current.heure_debut).slice(0, 5);
  const end = typeof body.heure_fin === "string" ? body.heure_fin : String(current.heure_fin).slice(0, 5);
  const room = body.salle === undefined ? current.salle : body.salle === null || body.salle === "" ? null : typeof body.salle === "string" ? body.salle.trim() : undefined;
  const manualTeacher = body.enseignant === undefined ? current.enseignant : body.enseignant === null || body.enseignant === "" ? null : typeof body.enseignant === "string" ? body.enseignant.trim() : undefined;
  const teacherId = body.teacher_id === undefined ? current.teacher_id : body.teacher_id === null || body.teacher_id === "" ? null : typeof body.teacher_id === "string" && UUID.test(body.teacher_id) ? body.teacher_id : undefined;

  if (!nom || nom.length > 120 || typeof day !== "number" || !Number.isInteger(day) || day < 0 || day > 6 ||
      !TIME.test(start) || !TIME.test(end) || minutes(start) >= minutes(end) ||
      room === undefined || (room && room.length > 64) || manualTeacher === undefined || (manualTeacher && manualTeacher.length > 120) || teacherId === undefined) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  let teacherName = manualTeacher;
  if (teacherId && teacherId !== current.teacher_id) {
    const { data: teacher } = await access.supabase.from("teachers").select("id,nom,prenom")
      .eq("id", teacherId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).is("archived_at", null).maybeSingle();
    if (!teacher) return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });
    teacherName = [teacher.prenom, teacher.nom].filter(Boolean).join(" ");
  } else if (teacherId === null) {
    teacherName = manualTeacher;
  }

  const { data: existing, error: conflictReadError } = await access.supabase.from("courses")
    .select("id,classe_id,teacher_id,enseignant,salle,heure_debut,heure_fin")
    .eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).eq("jour_semaine", day).is("archived_at", null);
  if (conflictReadError) return NextResponse.json({ error: "verification_conflits_indisponible" }, { status: 500 });
  const conflict = findScheduleConflict({ id, classe_id: current.classe_id, teacher_id: teacherId, enseignant: teacherName, salle: room, heure_debut: start, heure_fin: end }, (existing ?? []) as Array<{ id: string; classe_id: string; teacher_id: string | null; enseignant: string | null; salle: string | null; heure_debut: string; heure_fin: string }>);
  if (conflict) return NextResponse.json({ error: "conflit_horaire", detail: conflict }, { status: 409 });

  const { data, error } = await access.supabase.from("courses").update({
    nom, jour_semaine: day, heure_debut: start, heure_fin: end, salle: room, enseignant: teacherName, teacher_id: teacherId,
  }).eq("id", id).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).is("archived_at", null)
    .select("id,nom,classe_id,salle,jour_semaine,heure_debut,heure_fin,enseignant,teacher_id,is_demo").maybeSingle();
  if (error?.code === "23P01") return NextResponse.json({ error: "conflit_horaire_concurrent" }, { status: 409 });
  if (error) return NextResponse.json({ error: "modification_cours_impossible" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "cours_introuvable" }, { status: 404 });

  await notify(access, id, "updated");
  const response = NextResponse.json({ course: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "parametre_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_requise" }, { status: 403 });
  const entitlement = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlement.ok) return NextResponse.json({ error: entitlement.error }, { status: entitlement.status });
  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:courses:delete" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { data, error } = await access.supabase.from("courses")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).is("archived_at", null)
    .select("id").maybeSingle();
  if (error) return NextResponse.json({ error: "suppression_cours_impossible" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "cours_introuvable" }, { status: 404 });

  await notify(access, id, "deleted");
  const response = NextResponse.json({ ok: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
