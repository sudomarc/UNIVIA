import { type NextRequest } from "next/server";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  advisingSummary,
  canTransitionIntervention,
  validateAdvisingActivation,
  validateSignalRule,
  type InterventionStatus,
  type SignalSource,
} from "@/lib/student-success";

type Context = { params: Promise<{ slug: string }> };

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

const SIGNAL_SOURCES: readonly SignalSource[] = [
  "absences",
  "progression",
  "published_results",
  "incomplete_admin_steps",
];

const INTERVENTION_STATUSES: readonly InterventionStatus[] = [
  "open",
  "in_progress",
  "waiting_student",
  "closed",
  "cancelled",
];

/**
 * GET /api/schools/[slug]/student-success — réglage (désactivé par
 * défaut), dossiers visibles par l'appelant et résumé sans note
 * confidentielle (#460). Repli 503 avant migration 20261227000033.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_read",
    "teacher_workspace",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  try {
    const admin = createSupabaseAdmin();
    let casesQuery = admin
      .from("advising_cases")
      .select("id,student_id,advisor_user_id,motive,status,due_on,outcome,created_at")
      .eq("school_id", access.school.id)
      .order("created_at", { ascending: false })
      .limit(500);
    // Visibilité strictement limitée : Direction/Admin voient le tenant,
    // tout autre rôle ne voit que ses dossiers de référent.
    if (!["director", "admin"].includes(access.role)) {
      casesQuery = casesQuery.eq("advisor_user_id", access.userId);
    }
    const [settings, cases] = await Promise.all([
      admin
        .from("advising_settings")
        .select(
          "school_id,enabled,workshop_reference,role_matrix_reference,retention_days"
        )
        .eq("school_id", access.school.id)
        .maybeSingle(),
      casesQuery,
    ]);
    const error = settings.error ?? cases.error;
    if (error) {
      const missing = isMissingTable(error.code);
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "accompagnement_indisponible" },
        { status: missing ? 503 : 500 }
      );
    }
    const enabled = settings.data?.enabled ?? false;
    const visibleCases = enabled ? (cases.data ?? []) : [];
    const today = new Date().toISOString().slice(0, 10);
    return tenantJson(access, {
      settings: settings.data ?? {
        school_id: access.school.id,
        enabled: false,
        workshop_reference: null,
        role_matrix_reference: null,
        retention_days: null,
      },
      cases: visibleCases,
      summary: advisingSummary(
        visibleCases.map((c) => ({
          status: c.status as InterventionStatus,
          due_on: c.due_on,
        })),
        today
      ),
    });
  } catch {
    return tenantJson(
      access,
      { error: "accompagnement_indisponible" },
      { status: 500 }
    );
  }
}

/**
 * POST — réglage, règle de signal (brouillon), dossier d'intervention,
 * action/note, transition. Aucune décision automatique : un dossier
 * est toujours ouvert par un humain habilité.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_write",
    "teacher_workspace",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!["director", "admin", "registrar", "teacher"].includes(access.role)) {
    return tenantJson(access, { error: "role_non_habilite" }, { status: 403 });
  }

  const rl = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:student-success",
  });
  if (!rl.allowed) {
    return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  }

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  try {
    const admin = createSupabaseAdmin();

    if (body.kind === "settings") {
      if (!["director", "admin"].includes(access.role)) {
        return tenantJson(access, { error: "direction_uniquement" }, { status: 403 });
      }
      const settings = {
        enabled: body.enabled === true,
        workshop_reference:
          typeof body.workshop_reference === "string"
            ? body.workshop_reference
            : null,
        role_matrix_reference:
          typeof body.role_matrix_reference === "string"
            ? body.role_matrix_reference
            : null,
        retention_days:
          typeof body.retention_days === "number" ? body.retention_days : null,
      };
      const validated = validateAdvisingActivation(settings);
      if (!validated.ok) {
        return tenantJson(access, { error: validated.error }, { status: 400 });
      }
      const { data, error } = await admin
        .from("advising_settings")
        .upsert(
          {
            school_id: access.school.id,
            ...settings,
            updated_by: access.userId,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "school_id" }
        )
        .select(
          "school_id,enabled,workshop_reference,role_matrix_reference,retention_days"
        )
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "reglage_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      return tenantJson(access, { settings: data });
    }

    if (body.kind === "signal_rule") {
      if (!["director", "admin"].includes(access.role)) {
        return tenantJson(access, { error: "direction_uniquement" }, { status: 403 });
      }
      const source = body.source;
      if (
        typeof source !== "string" ||
        !SIGNAL_SOURCES.includes(source as SignalSource)
      ) {
        return tenantJson(access, { error: "source_invalide" }, { status: 400 });
      }
      const rule = {
        source: source as SignalSource,
        version: typeof body.version === "number" ? body.version : 0,
        status: "draft" as const,
        threshold: typeof body.threshold === "number" ? body.threshold : -1,
        explanation:
          typeof body.explanation === "string" ? body.explanation : "",
        approved_by: null,
      };
      const validated = validateSignalRule(rule);
      if (!validated.ok) {
        return tenantJson(access, { error: validated.error }, { status: 400 });
      }
      const { data, error } = await admin
        .from("advising_signal_rules")
        .insert({
          school_id: access.school.id,
          source: rule.source,
          version: rule.version,
          threshold: rule.threshold,
          explanation: rule.explanation,
          status: "draft",
          created_by: access.userId,
        })
        .select("id,source,version,threshold,explanation,status")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        const duplicate = error.code === "23505";
        return tenantJson(
          access,
          {
            error: missing
              ? "fonctionnalite_non_deployee"
              : duplicate
                ? "version_regle_existante"
                : "creation_impossible",
          },
          { status: missing ? 503 : duplicate ? 409 : 500 }
        );
      }
      return tenantJson(access, { signal_rule: data }, { status: 201 });
    }

    if (body.kind === "case") {
      if (!["director", "admin", "registrar"].includes(access.role)) {
        return tenantJson(access, { error: "role_non_habilite" }, { status: 403 });
      }
      const studentId = typeof body.student_id === "string" ? body.student_id : "";
      const motive = typeof body.motive === "string" ? body.motive.trim() : "";
      const advisorUserId =
        typeof body.advisor_user_id === "string" ? body.advisor_user_id : null;
      if (
        !UUID_PATTERN.test(studentId) ||
        motive.length < 3 ||
        motive.length > 500 ||
        (advisorUserId !== null && !UUID_PATTERN.test(advisorUserId))
      ) {
        return tenantJson(access, { error: "dossier_invalide" }, { status: 400 });
      }
      const [student, advisor] = await Promise.all([
        admin
          .from("students")
          .select("id")
          .eq("id", studentId)
          .eq("school_id", access.school.id)
          .maybeSingle(),
        advisorUserId
          ? admin
              .from("school_memberships")
              .select("user_id")
              .eq("school_id", access.school.id)
              .eq("user_id", advisorUserId)
              .eq("status", "active")
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      if (student.error ?? advisor.error) {
        return tenantJson(
          access,
          { error: "accompagnement_indisponible" },
          { status: 500 }
        );
      }
      if (!student.data) {
        return tenantJson(access, { error: "etudiant_hors_etablissement" }, { status: 403 });
      }
      if (advisorUserId && !advisor.data) {
        return tenantJson(access, { error: "referent_hors_etablissement" }, { status: 403 });
      }
      const { data, error } = await admin
        .from("advising_cases")
        .insert({
          school_id: access.school.id,
          student_id: studentId,
          advisor_user_id: advisorUserId,
          motive,
          status: "open",
          due_on: typeof body.due_on === "string" ? body.due_on : null,
          created_by: access.userId,
        })
        .select("id,student_id,advisor_user_id,motive,status,due_on")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "creation_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      await admin.from("advising_actions").insert({
        school_id: access.school.id,
        case_id: data.id,
        action_type: "case_opened",
        actor_user_id: access.userId,
      });
      return tenantJson(access, { case: data }, { status: 201 });
    }

    if (body.kind === "note" || body.kind === "transition") {
      const caseId = typeof body.case_id === "string" ? body.case_id : "";
      if (!UUID_PATTERN.test(caseId)) {
        return tenantJson(access, { error: "dossier_invalide" }, { status: 400 });
      }
      const { data: advisingCase, error: readError } = await admin
        .from("advising_cases")
        .select("id,status,advisor_user_id")
        .eq("id", caseId)
        .eq("school_id", access.school.id)
        .maybeSingle();
      if (readError) {
        const missing = isMissingTable(readError.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "accompagnement_indisponible" },
          { status: missing ? 503 : 500 }
        );
      }
      if (!advisingCase) {
        return tenantJson(access, { error: "dossier_introuvable" }, { status: 404 });
      }
      const canAct =
        ["director", "admin"].includes(access.role) ||
        advisingCase.advisor_user_id === access.userId;
      if (!canAct) {
        return tenantJson(access, { error: "dossier_non_visible" }, { status: 403 });
      }

      if (body.kind === "note") {
        const note = typeof body.note === "string" ? body.note.trim() : "";
        if (note.length < 1 || note.length > 5000) {
          return tenantJson(access, { error: "note_invalide" }, { status: 400 });
        }
        const { data, error } = await admin
          .from("advising_case_notes")
          .insert({
            school_id: access.school.id,
            case_id: caseId,
            author_user_id: access.userId,
            note,
          })
          .select("id,case_id,created_at")
          .single();
        if (error) {
          const missing = isMissingTable(error.code);
          return tenantJson(
            access,
            { error: missing ? "fonctionnalite_non_deployee" : "note_impossible" },
            { status: missing ? 503 : 500 }
          );
        }
        await admin.from("advising_actions").insert({
          school_id: access.school.id,
          case_id: caseId,
          action_type: "follow_up",
          actor_user_id: access.userId,
        });
        return tenantJson(access, { note: data }, { status: 201 });
      }

      const to = body.to_status;
      if (
        typeof to !== "string" ||
        !INTERVENTION_STATUSES.includes(to as InterventionStatus)
      ) {
        return tenantJson(access, { error: "etat_invalide" }, { status: 400 });
      }
      const target = to as InterventionStatus;
      if (
        !canTransitionIntervention(
          advisingCase.status as InterventionStatus,
          target
        )
      ) {
        return tenantJson(access, { error: "transition_interdite" }, { status: 409 });
      }
      const outcome =
        typeof body.outcome === "string" ? body.outcome.slice(0, 1000) : null;
      if (target === "closed" && !(outcome ?? "").trim()) {
        return tenantJson(access, { error: "resultat_requis" }, { status: 400 });
      }
      const { data, error } = await admin
        .from("advising_cases")
        .update({
          status: target,
          outcome: target === "closed" ? outcome : undefined,
          closed_at:
            target === "closed" ? new Date().toISOString() : undefined,
          updated_at: new Date().toISOString(),
        })
        .eq("id", caseId)
        .eq("school_id", access.school.id)
        .eq("status", advisingCase.status)
        .select("id,status,outcome,closed_at")
        .maybeSingle();
      if (error || !data) {
        return tenantJson(access, { error: "transition_concurrente" }, { status: 409 });
      }
      await admin.from("advising_actions").insert({
        school_id: access.school.id,
        case_id: caseId,
        action_type:
          target === "closed"
            ? "closed"
            : target === "cancelled"
              ? "cancelled"
              : "status_changed",
        actor_user_id: access.userId,
        detail: `${advisingCase.status} -> ${target}`,
      });
      return tenantJson(access, { case: data });
    }

    return tenantJson(access, { error: "type_invalide" }, { status: 400 });
  } catch {
    return tenantJson(
      access,
      { error: "accompagnement_indisponible" },
      { status: 500 }
    );
  }
}
