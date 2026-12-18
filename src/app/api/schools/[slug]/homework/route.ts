import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
} from "@/lib/academic-route-auth";
import { checkHomeworkInput, visibleHomework } from "@/lib/teacher-homework";

type Context = { params: Promise<{ slug: string }> };
const COLUMNS =
  "id,school_id,teaching_assignment_id,teacher_id,student_group_id,title,instructions,due_date,status,created_at";

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205" || code === "42703";
}

/**
 * Devoirs enseignant (#537) : créer pour une de ses affectations
 * actives, enseignant et groupe dérivés de l'affectation serveur,
 * jamais du client. Scolarité/Direction lisent tout le tenant.
 * Repli 503 tant que la migration 20261228000003 n'est pas appliquée.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, ["academic_read", "teacher_workspace"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  const { data, error } = await access.supabase
    .from("course_homework").select(COLUMNS)
    .eq("school_id", access.school.id).eq("status", "published")
    .order("due_date", { ascending: true }).limit(500);
  if (error) {
    const missing = isMissingTable(error.code);
    return tenantJson(access, { error: missing ? "fonctionnalite_non_deployee" : "devoirs_indisponibles" }, { status: missing ? 503 : 500 });
  }
  const staffReader = access.role !== "teacher";
  return tenantJson(access, { homework: visibleHomework(data ?? [], access.teacherId, staffReader) });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, ["academic_write", "teacher_workspace"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:homework:create" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });
  const today = new Date().toISOString().slice(0, 10);
  const checked = checkHomeworkInput(body, today);
  if (!checked.ok) return tenantJson(access, { error: checked.error }, { status: 400 });

  const { data: assignment, error: assignmentError } = await access.supabase
    .from("teaching_assignments")
    .select("id,school_id,teacher_id,student_group_id,is_active,closed_at")
    .eq("id", checked.input.teachingAssignmentId)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (assignmentError || !assignment || !assignment.is_active || assignment.closed_at) {
    return tenantJson(access, { error: "affectation_hors_perimetre" }, { status: 403 });
  }
  if (access.role === "teacher" && assignment.teacher_id !== access.teacherId) {
    return tenantJson(access, { error: "affectation_hors_perimetre" }, { status: 403 });
  }

  const { data, error } = await access.supabase
    .from("course_homework")
    .insert({
      school_id: access.school.id,
      teaching_assignment_id: assignment.id,
      teacher_id: assignment.teacher_id,
      student_group_id: assignment.student_group_id,
      title: checked.input.title,
      instructions: checked.input.instructions,
      due_date: checked.input.dueDate,
      created_by: access.userId,
    })
    .select(COLUMNS).single();
  if (error) {
    const missing = isMissingTable(error.code);
    return tenantJson(access, { error: missing ? "fonctionnalite_non_deployee" : "devoir_non_enregistre" }, { status: missing ? 503 : 500 });
  }
  return tenantJson(access, { homework: data }, { status: 201 });
}
