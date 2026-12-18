import { NextResponse, type NextRequest } from "next/server";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  teacherCanActOnAssignment,
  validateLessonLog,
  type TeacherAssignmentScope,
} from "@/lib/teacher-workspace";

type Context = { params: Promise<{ slug: string }> };

const COLUMNS =
  "id,teacher_id,teaching_assignment_id,student_group_id,session_date,title,content,syllabus_progress_percent,resources,status,created_at,updated_at";

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

/**
 * GET /api/schools/[slug]/lesson-logs — cahier de texte (#433).
 * L'enseignant ne voit que ses entrées ; Direction/Scolarité lisent le
 * tenant. Repli 503 tant que la migration 20261227000023 n'est pas
 * appliquée en Production.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "teacher_workspace",
    "academic_read",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "tenant:lesson-logs",
  });
  if (!rl.allowed) {
    return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  }
  if (access.role === "teacher" && !access.teacherId) {
    return tenantJson(access, { error: "enseignant_non_rattache" }, { status: 403 });
  }

  try {
    const admin = createSupabaseAdmin();
    let query = admin
      .from("lesson_logs")
      .select(COLUMNS)
      .eq("school_id", access.school.id)
      .order("session_date", { ascending: false })
      .limit(100);
    if (access.role === "teacher") {
      query = query.eq("teacher_id", access.teacherId);
    }
    const { data, error } = await query;
    if (error) {
      const missing = isMissingTable(error.code);
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "cahier_indisponible" },
        { status: missing ? 503 : 500 }
      );
    }
    return tenantJson(access, { lesson_logs: data ?? [] });
  } catch {
    return tenantJson(access, { error: "cahier_indisponible" }, { status: 500 });
  }
}

/**
 * POST — nouvelle entrée, enseignant auteur uniquement, sur une de ses
 * affectations actives couvrant la date de séance.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "teacher_workspace",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (access.role !== "teacher" || !access.teacherId) {
    return tenantJson(access, { error: "enseignant_uniquement" }, { status: 403 });
  }

  const rl = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:lesson-logs:create",
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const assignmentId =
    typeof body.teaching_assignment_id === "string"
      ? body.teaching_assignment_id
      : "";
  if (!UUID_PATTERN.test(assignmentId)) {
    return tenantJson(access, { error: "affectation_invalide" }, { status: 400 });
  }

  const validated = validateLessonLog({
    session_date: typeof body.session_date === "string" ? body.session_date : "",
    title: typeof body.title === "string" ? body.title : "",
    content: typeof body.content === "string" ? body.content : "",
    syllabus_progress_percent:
      typeof body.syllabus_progress_percent === "number"
        ? body.syllabus_progress_percent
        : -1,
    resources: Array.isArray(body.resources)
      ? (body.resources as { title: string; url: string }[])
      : undefined,
    status: body.status === "published" ? "published" : "draft",
  });
  if (!validated.ok) {
    return tenantJson(access, { error: validated.error }, { status: 400 });
  }

  try {
    const admin = createSupabaseAdmin();
    const { data: assignment, error: assignmentError } = await admin
      .from("teaching_assignments")
      .select(
        "id,school_id,teacher_id,student_group_id,starts_on,ends_on,is_active,closed_at"
      )
      .eq("id", assignmentId)
      .eq("school_id", access.school.id)
      .maybeSingle();
    if (assignmentError) {
      const missingColumn =
        assignmentError.code === "42703" || assignmentError.code === "PGRST204";
      return tenantJson(
        access,
        {
          error: missingColumn
            ? "fonctionnalite_non_deployee"
            : "affectation_indisponible",
        },
        { status: missingColumn ? 503 : 500 }
      );
    }

    const scope = assignment as TeacherAssignmentScope | null;
    if (
      !teacherCanActOnAssignment(
        scope,
        access.school.id,
        access.teacherId,
        validated.value.session_date
      )
    ) {
      return tenantJson(
        access,
        { error: "affectation_hors_perimetre" },
        { status: 403 }
      );
    }

    const { data: created, error: insertError } = await admin
      .from("lesson_logs")
      .insert({
        school_id: access.school.id,
        teacher_id: access.teacherId,
        teaching_assignment_id: assignmentId,
        student_group_id: scope?.student_group_id ?? null,
        ...validated.value,
        created_by: access.userId,
      })
      .select(COLUMNS)
      .single();
    if (insertError) {
      const missing = isMissingTable(insertError.code);
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "creation_impossible" },
        { status: missing ? 503 : 500 }
      );
    }
    return tenantJson(access, { lesson_log: created }, { status: 201 });
  } catch {
    return tenantJson(access, { error: "creation_impossible" }, { status: 500 });
  }
}
