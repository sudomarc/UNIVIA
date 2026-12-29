import { type NextRequest } from "next/server";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";
import { isIsoDate } from "@/lib/admissions-deadline";
import { applyRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { schoolInstant } from "@/lib/time";

/**
 * Enregistre la présence/absence d'un enseignant via scan de sa carte,
 * pour le calcul de son salaire horaire.
 *
 * Direction/Admin de l'établissement uniquement ; tout est borné au tenant
 * résolu côté serveur. `teachers` n'a pas de colonne code_qr : le code
 * scanné est l'identifiant (UUID) de l'enseignant.
 *
 * Contraintes teacher_activities respectées : subject non nul,
 * validated=true exige validated_at, et une ligne sans course_id ne peut
 * être que « present » avec hours > 0. Une absence retire donc la ligne de
 * scan du jour (aucune heure payée) au lieu d'insérer une ligne invalide.
 * Un re-scan le même jour met à jour la ligne de scan existante au lieu
 * d'empiler des heures ; les activités de cours réelles ne sont jamais
 * touchées (subject distinct, course_id non nul).
 */
const SCAN_SUBJECT = "Présence — scan carte enseignant";
const SCAN_HOURS = 1;

type Context = { params: Promise<{ slug: string }> };

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, ["academic_write"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!["director", "admin"].includes(access.role)) {
    return tenantJson(access, { error: "permission_scan_enseignant_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 120,
    windowMs: 60_000,
    keyPrefix: "api:tenant-teacher-payroll-scan",
  });
  if (!rateLimit.allowed) {
    return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  }

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const scanCode = typeof body.teacher_scan_code === "string" ? body.teacher_scan_code.trim() : "";
  if (!UUID_PATTERN.test(scanCode)) {
    return tenantJson(access, { error: "code_carte_invalide" }, { status: 400 });
  }
  const activityDate = body.activity_date;
  if (!isIsoDate(activityDate) || activityDate > schoolInstant().jour) {
    return tenantJson(access, { error: "date_invalide" }, { status: 400 });
  }
  const attendanceStatus = body.attendance_status;
  if (attendanceStatus !== "present" && attendanceStatus !== "absent") {
    return tenantJson(access, { error: "statut_invalide" }, { status: 400 });
  }

  const admin = createSupabaseAdmin();
  const { data: teacher, error: teacherError } = await admin
    .from("teachers")
    .select("id,nom,prenom")
    .eq("id", scanCode)
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .maybeSingle();
  if (teacherError) {
    return tenantJson(access, { error: "enregistrement_impossible" }, { status: 500 });
  }
  if (!teacher) {
    return tenantJson(access, { error: "enseignant_non_trouve" }, { status: 404 });
  }

  const { data: existing, error: existingError } = await admin
    .from("teacher_activities")
    .select("id,hours")
    .eq("teacher_id", teacher.id)
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .eq("activity_date", activityDate)
    .eq("subject", SCAN_SUBJECT)
    .is("course_id", null)
    .maybeSingle();
  if (existingError) {
    return tenantJson(access, { error: "enregistrement_impossible" }, { status: 500 });
  }

  if (attendanceStatus === "absent") {
    if (existing) {
      const { error } = await admin
        .from("teacher_activities")
        .delete()
        .eq("id", existing.id)
        .eq("school_id", access.school.id);
      if (error) {
        return tenantJson(access, { error: "enregistrement_impossible" }, { status: 500 });
      }
    }
    return tenantJson(access, {
      ok: true,
      teacher: { id: teacher.id, nom: teacher.nom, prenom: teacher.prenom },
      activity: { date: activityDate, hours: 0, attendance_status: "absent" },
    });
  }

  const now = new Date().toISOString();
  const write = existing
    ? admin
        .from("teacher_activities")
        .update({
          hours: SCAN_HOURS,
          attendance_status: "present",
          validated: true,
          validated_at: now,
          validated_by: access.userId,
          updated_at: now,
        })
        .eq("id", existing.id)
        .eq("school_id", access.school.id)
        .select("hours")
        .maybeSingle()
    : admin
        .from("teacher_activities")
        .insert({
          teacher_id: teacher.id,
          school_id: access.school.id,
          is_demo: access.school.is_demo,
          activity_date: activityDate,
          subject: SCAN_SUBJECT,
          hours: SCAN_HOURS,
          attendance_status: "present",
          validated: true,
          validated_at: now,
          validated_by: access.userId,
          created_by: access.userId,
        })
        .select("hours")
        .maybeSingle();
  const { data: activity, error: activityError } = await write;
  if (activityError) {
    return tenantJson(access, { error: "enregistrement_impossible" }, { status: 500 });
  }

  return tenantJson(access, {
    ok: true,
    teacher: { id: teacher.id, nom: teacher.nom, prenom: teacher.prenom },
    activity: {
      date: activityDate,
      hours: activity?.hours ?? SCAN_HOURS,
      attendance_status: "present",
    },
  });
}
