import { NextResponse, type NextRequest } from "next/server";
import {
  canTransitionApplication,
  isApplicationStatus,
  isDecisionReason,
  isDecisionStatus,
} from "@/lib/admissions";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { candidateTransitionEvent } from "@/lib/notification-emit";
import { emitNotificationFromServer } from "@/lib/notification-outbox-server";
import { validateAdditionalDocsDeadline } from "@/lib/admissions-deadline";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Context = { params: Promise<{ slug: string; id: string }> };

function canManageAdmission(actorRole: string): boolean {
  return ["director", "admin", "admissions"].includes(actorRole);
}

/** Map a transition RPC failure onto an accurate HTTP status and stable error code. */
function transitionFailure(message: string): { error: string; status: 400 | 403 | 409 | 500 } {
  const text = message ?? "";
  if (/decision reason required/i.test(text)) return { error: "motif_decision_requis", status: 400 };
  if (/only the institutional authority may decide/i.test(text)) {
    return { error: "decision_reservee_direction", status: 403 };
  }
  if (/decision replay does not match existing outcome/i.test(text)) {
    return { error: "rejeu_decision_incompatible", status: 409 };
  }
  if (/transition replay does not match existing outcome/i.test(text)) {
    return { error: "rejeu_transition_incompatible", status: 409 };
  }
  if (/admissions permission required/i.test(text)) {
    return { error: "permission_admissions_requise", status: 403 };
  }
  if (/admissions entitlement required/i.test(text)) {
    return { error: "module_admissions_requis", status: 403 };
  }
  if (/workflow permission required/i.test(text)) {
    return { error: "permission_workflow_requise", status: 403 };
  }
  if (/workflow transition reason required/i.test(text)) {
    return { error: "motif_transition_requis", status: 400 };
  }
  if (/workflow transition condition not satisfied/i.test(text)) {
    return { error: "condition_workflow_non_satisfaite", status: 409 };
  }
  if (/workflow transition missing or ambiguous/i.test(text)) {
    return { error: "transition_workflow_indisponible", status: 409 };
  }
  if (/required document not verified/i.test(text)) return { error: "pieces_non_verifiees", status: 409 };
  if (/invalid application transition/i.test(text)) return { error: "transition_invalide", status: 409 };
  if (/outside current school/i.test(text)) return { error: "etablissement_invalide", status: 403 };
  return { error: "mise_a_jour_impossible", status: 500 };
}

async function authorize(request: NextRequest, slug: string) {
  const access = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!access.ok) return { response: NextResponse.json({ error: access.error }, { status: access.status }) };
  if (!canManageAdmission(access.access.role)) {
    return { response: NextResponse.json({ error: "permission_admissions_requise" }, { status: 403 }) };
  }
  return { access: access.access };
}

interface ApplicationRaw {
  id: string;
  status: string;
  workflow_version_id: string | null;
  form_data: Record<string, unknown> | null;
  documents: unknown;
  admin_notes: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  decided_at: string | null;
  candidate_id: string;
  admission_program_id: string;
  candidates: { id: string; email: string; full_name: string; phone: string | null; date_of_birth: string | null; nationality: string | null }[];
  admission_programs: {
    id: string;
    program_id: string;
    academic_year_id: string;
    application_fee_gnf: number;
    programs: { id: string; name: string; code: string; degree_type: string }[];
    academic_years: { id: string; label: string }[];
  }[];
  application_documents: { id: string; document_type: string; file_name: string; file_size: number; mime_type: string; uploaded_at: string; verified: boolean }[];
  application_events: { id: string; event_type: string; actor_id: string | null; actor_role: string; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null; description: string | null; created_at: string }[];
  reference: string;
  created_at: string;
  updated_at: string;
}


export async function GET(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;

  const entitlementCheck = await requireModuleAccessFromSchoolAccess(guard.access, "admissions");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:admissions:application:read" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const supabase = guard.access.supabase;

  const result = await supabase.from("applications")
    .select(`
      id, reference, status, workflow_version_id, form_data, documents, admin_notes,
      submitted_at, reviewed_at, decided_at,
      candidate_id,
      admission_program_id,
      candidates!inner(id, email, full_name, phone, date_of_birth, nationality),
      admission_programs!inner(
        id, program_id, academic_year_id, application_fee_gnf,
        programs!inner(id, name, code, degree_type),
        academic_years!inner(id, label)
      ),
      application_documents(id, document_type, file_name, file_size, mime_type, uploaded_at, verified),
      application_events(id, event_type, actor_id, actor_role, old_data, new_data, description, created_at)
    `)
    .eq("id", id)
    .eq("school_id", guard.access.school.id)
    .maybeSingle();

  const { data: application, error } = result as { data: ApplicationRaw | null; error: unknown };

  let transformedApplication: ApplicationRaw | null = application;
  if (application) {
    const candidate = application.candidates?.[0] ?? null;
    const admissionProgram = application.admission_programs?.[0] ?? null;
    let transformedAdmissionProgram = null;
    if (admissionProgram) {
      transformedAdmissionProgram = {
        ...admissionProgram,
        programs: admissionProgram.programs?.[0] ?? null,
        academic_years: admissionProgram.academic_years?.[0] ?? null,
      };
    }
    transformedApplication = {
      ...application,
      candidates: candidate,
      admission_programs: transformedAdmissionProgram,
    } as unknown as ApplicationRaw;
  }

  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!transformedApplication) return NextResponse.json({ error: "candidature_introuvable" }, { status: 404 });

  const response = NextResponse.json({ application: transformedApplication });
  if (guard.access.session) setSessionCookies(response, guard.access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;

  const entitlementCheck = await requireModuleAccessFromSchoolAccess(guard.access, "admissions");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:admissions:application:update" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const status = typeof body.status === "string" ? body.status : undefined;
  const adminNotes = body.admin_notes === undefined || body.admin_notes === "" ? null : typeof body.admin_notes === "string" ? body.admin_notes.trim() : null;
  const decisionReason = typeof body.decision_reason === "string" ? body.decision_reason.trim() : "";
  if (
    body.transition_reason !== undefined
    && (typeof body.transition_reason !== "string" || body.transition_reason.trim().length > 1000)
  ) {
    return NextResponse.json({ error: "motif_transition_invalide" }, { status: 400 });
  }
  const deadlineInput = body.additional_docs_deadline;

  if (status === undefined && adminNotes === null) {
    return NextResponse.json({ error: "aucune_modification" }, { status: 400 });
  }

  const supabase = guard.access.supabase;

  const { data: application, error: appError } = await supabase.from("applications")
    .select("id, status, candidate_id, reference")
    .eq("id", id)
    .eq("school_id", guard.access.school.id)
    .maybeSingle();

  if (appError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!application) return NextResponse.json({ error: "candidature_introuvable" }, { status: 404 });

  // Valider les transitions de statut
  const currentStatus = (application as Record<string, unknown>).status as string;
  const transitionReason = typeof body.transition_reason === "string"
    ? body.transition_reason.trim()
    : "";
  if (status !== undefined) {
    if (!isApplicationStatus(currentStatus) || !isApplicationStatus(status)
      || (currentStatus !== status
        && !canTransitionApplication(guard.access.role, currentStatus, status))) {
      return NextResponse.json({ error: "transition_invalide" }, { status: 400 });
    }

    // An official decision always carries a candidate-facing motive. Internal
    // notes stay staff-only and are never reused as the decision reason.
    if (isDecisionStatus(status) && !isDecisionReason(decisionReason)) {
      return NextResponse.json({ error: "motif_decision_requis" }, { status: 400 });
    }

    // Délai de pièces complémentaires (#320) : seulement avec la
    // demande de pièces, date ISO aujourd'hui ou future.
    let additionalDocsDeadline: string | null = null;
    if (deadlineInput !== undefined && deadlineInput !== null) {
      if (status !== "additional_docs_requested") {
        return NextResponse.json({ error: "delai_pieces_sans_demande" }, { status: 400 });
      }
      const validated = validateAdditionalDocsDeadline(
        deadlineInput,
        new Date().toISOString().slice(0, 10)
      );
      if (!validated.ok) {
        return NextResponse.json({ error: validated.error }, { status: 400 });
      }
      additionalDocsDeadline = validated.deadline;
    }

    // The audited transition RPC runs with the caller's own JWT so that the
    // actor, the school role and the tenant are the authenticated ones.
    const correlationId = crypto.randomUUID();
    const { data: rpcData, error: rpcError } = await guard.access.supabase.rpc(
      "transition_application",
      {
        p_application_id: id,
        p_target_status: status,
        p_reason: isDecisionStatus(status) ? decisionReason : transitionReason,
        p_correlation_id: correlationId,
      }
    );
    if (rpcError) {
      const failure = transitionFailure(rpcError.message ?? "");
      return NextResponse.json({ error: failure.error }, { status: failure.status });
    }

    // Notes sent in the same request are persisted after the transition so a
    // staff member never loses an instruction while recording a decision.
    if (adminNotes !== null) {
      const { error: notesError } = await supabase.from("applications")
        .update({ admin_notes: adminNotes })
        .eq("id", id)
        .eq("school_id", guard.access.school.id);
      if (notesError) {
        return NextResponse.json({ error: "mise_a_jour_impossible" }, { status: 500 });
      }
    }

    // Notification candidat après transition confirmée (#221) :
    // émission idempotente, jamais bloquante pour la décision.
    const appRow = application as Record<string, unknown>;
    // Stockage du délai après transition confirmée ; colonne absente
    // tant que la migration #320 n'est pas appliquée = signalé, jamais
    // bloquant pour la transition déjà confirmée.
    let deadlineStored: string | null = null;
    if (additionalDocsDeadline) {
      const { error: deadlineError } = await supabase.from("applications")
        .update({ additional_docs_deadline: additionalDocsDeadline })
        .eq("id", id)
        .eq("school_id", guard.access.school.id);
      deadlineStored = deadlineError ? "non_deploye" : additionalDocsDeadline;
    }
    const event = candidateTransitionEvent({
      applicationId: id,
      reference: String(appRow.reference ?? ""),
      schoolSlug: guard.access.school.slug,
      from: currentStatus as never,
      to: status as never,
      deadline: additionalDocsDeadline,
    });
    const notification = event
      ? await emitNotificationFromServer({
          schoolId: guard.access.school.id,
          schoolSlug: guard.access.school.slug,
          recipientUserId: String(appRow.candidate_id ?? ""),
          event,
        })
      : null;
    const response = NextResponse.json({
      application: rpcData,
      notification: notification
        ? notification.ok
          ? "en_file"
          : "indisponible"
        : "aucune",
      additional_docs_deadline: deadlineStored,
    });
    if (guard.access.session) setSessionCookies(response, guard.access.session);
    return response;
  }

  if (adminNotes !== null) {
    const { data, error } = await supabase.from("applications")
      .update({ admin_notes: adminNotes })
      .eq("id", id)
      .select("id, admin_notes, updated_at")
      .maybeSingle();

    if (error) return NextResponse.json({ error: "mise_a_jour_impossible" }, { status: 500 });

    const response = NextResponse.json({ application: data });
    if (guard.access.session) setSessionCookies(response, guard.access.session);
    return response;
  }

  return NextResponse.json({ error: "aucune_modification" }, { status: 400 });
}
