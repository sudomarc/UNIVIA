import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { candidateJson, resolveCandidateSession } from "@/lib/candidate-auth";
import { canTransitionApplication } from "@/lib/admissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { isIdempotentResubmission, missingRequiredDocuments } from "@/lib/candidate-application";
import { candidateTransitionEvent } from "@/lib/notification-emit";
import { emitNotificationFromServer } from "@/lib/notification-outbox-server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * GET /api/admissions/candidates/me/applications/[id]
 * Récupère une candidature du candidat connecté.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const auth = await resolveCandidateSession(request);
  if (!auth.ok) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  const { user, accessToken } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "candidate:application:read" });
  if (!rl.allowed) return candidateJson(auth, { error: "trop_de_requetes" }, { status: 429 });

  const supabaseAdmin = createServerSupabase(accessToken);

  const { data: application, error } = await supabaseAdmin.from("applications")
    .select(`
      id, reference, status, workflow_version_id, form_data, documents,
      submitted_at, reviewed_at, decided_at, decision_reason,
      admission_program_id,
      admission_programs!inner(
        id, school_id,
        programs!inner(id, name, code, degree_type),
        academic_years!inner(id, label),
        schools!inner(id, name, slug)
      ),
      application_documents(id, document_type, file_name, file_size, mime_type, uploaded_at, verified)
    `)
    .eq("id", id)
    .eq("candidate_id", user.id)
    .maybeSingle();

  if (error) return candidateJson(auth, { error: "erreur_base" }, { status: 500 });
  if (!application) return candidateJson(auth, { error: "candidature_introuvable" }, { status: 404 });

  // Délai de pièces complémentaires (#320), lecture tolérante : la
  // colonne n'existe qu'après application autorisée de la migration.
  const { data: deadlineRow } = await supabaseAdmin.from("applications")
    .select("additional_docs_deadline")
    .eq("id", id)
    .eq("candidate_id", user.id)
    .maybeSingle();
  return candidateJson(auth, {
    application: {
      ...application,
      additional_docs_deadline:
        (deadlineRow as { additional_docs_deadline?: string | null } | null)
          ?.additional_docs_deadline ?? null,
    },
  });
}

/**
 * PATCH /api/admissions/candidates/me/applications/[id]
 * Met à jour une candidature (brouillon ou soumission).
 */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const auth = await resolveCandidateSession(request);
  if (!auth.ok) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  const { user, accessToken } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "candidate:application:update" });
  if (!rl.allowed) return candidateJson(auth, { error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return candidateJson(auth, { error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return candidateJson(auth, { error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as Record<string, unknown>;
  const form_data = body.form_data === undefined
    ? undefined
    : body.form_data !== null && typeof body.form_data === "object" && !Array.isArray(body.form_data)
      ? body.form_data
      : null;
  const submit = body.submit === true;

  if (body.form_data !== undefined && form_data === null) {
    return candidateJson(auth, { error: "form_data_invalide" }, { status: 400 });
  }
  if (form_data !== undefined) {
    const serializedFormData = JSON.stringify(form_data);
    if (serializedFormData.length > 100_000) {
      return candidateJson(auth, { error: "form_data_trop_volumineux" }, { status: 413 });
    }
  }

  if (form_data === undefined && !submit) {
    return candidateJson(auth, { error: "aucune_modification" }, { status: 400 });
  }

  const supabaseAdmin = createServerSupabase(accessToken);

  if (submit) {
    // Idempotence + pièces obligatoires (#175) : une resoumission renvoie
    // la candidature existante ; un dossier incomplet est refusé avant
    // la transition, avec la liste des pièces manquantes.
    const { data: current, error: currentError } = await supabaseAdmin.from("applications")
      .select("id, reference, status, workflow_version_id, submitted_at, school_id, admission_programs!inner(required_documents, schools!inner(slug)), application_documents(document_type)")
      .eq("id", id)
      .eq("candidate_id", user.id)
      .maybeSingle();
    if (currentError) return candidateJson(auth, { error: "erreur_base" }, { status: 500 });
    if (!current) return candidateJson(auth, { error: "candidature_introuvable" }, { status: 404 });
    if (isIdempotentResubmission(current.status)) {
      return candidateJson(auth, {
        application: {
          application_id: current.id,
          reference: current.reference,
          status: current.status,
          workflow_version_id: current.workflow_version_id,
          submitted_at: current.submitted_at,
        },
        idempotent: true,
      });
    }
    const program = Array.isArray(current.admission_programs)
      ? current.admission_programs[0]
      : current.admission_programs;
    const provided = (current.application_documents ?? []).map(
      (document: { document_type: string }) => document.document_type
    );
    const missing = missingRequiredDocuments(program?.required_documents, provided);
    if (missing.length > 0) {
      return candidateJson(
        auth,
        { error: "pieces_manquantes", pieces_manquantes: missing },
        { status: 422 }
      );
    }

    // Submission is a server-side transition: the database owns the status and
    // stamps `submitted_at` itself, so a candidate can never set an
    // institutional field (the status transition trigger rejects it).
    const { data: submitted, error: submitError } = await supabaseAdmin.rpc(
      "submit_candidate_application",
      {
        p_application_id: id,
        p_form_data: form_data ?? null,
        p_correlation_id: crypto.randomUUID(),
      }
    );
    if (submitError) {
      const message = submitError.message ?? "";
      const status = /not found|not your application/i.test(message) ? 404
        : /only a draft/i.test(message) ? 400
          : /application window|published/i.test(message) ? 409
            : /duplicate|already/i.test(message) ? 409
              : 500;
      const error = status === 404 ? "candidature_introuvable"
        : status === 400 ? "seul_brouillon_soumittable"
          : status === 409 ? (/duplicate|already/i.test(message) ? "candidature_deja_en_cours" : "candidatures_cloturees")
            : "soumission_impossible";
      return candidateJson(auth, { error }, { status });
    }
    // Notification après confirmation serveur (#221) : émission
    // idempotente dans l'outbox, jamais bloquante pour la soumission.
    const programRow = Array.isArray(current.admission_programs)
      ? current.admission_programs[0]
      : current.admission_programs;
    const schoolRow = Array.isArray(programRow?.schools)
      ? programRow.schools[0]
      : programRow?.schools;
    const event = schoolRow?.slug
      ? candidateTransitionEvent({
          applicationId: current.id,
          reference: current.reference,
          schoolSlug: schoolRow.slug,
          from: current.status as never,
          to: "submitted",
        })
      : null;
    const notification = event
      ? await emitNotificationFromServer({
          schoolId: current.school_id,
          schoolSlug: schoolRow.slug,
          recipientUserId: user.id,
          event,
        })
      : { ok: false as const, error: "evenement_non_catalogue" };
    return candidateJson(auth, {
      application: {
        ...(submitted as Record<string, unknown>),
        workflow_version_id: current.workflow_version_id,
      },
      notification: notification.ok ? "en_file" : "indisponible",
    });
  }

  const { data: application, error: appError } = await supabaseAdmin.from("applications")
    .select("id, status, admission_program_id")
    .eq("id", id)
    .eq("candidate_id", user.id)
    .maybeSingle();

  if (appError) return candidateJson(auth, { error: "erreur_base" }, { status: 500 });
  if (!application) return candidateJson(auth, { error: "candidature_introuvable" }, { status: 404 });

  // A candidate may only complete a file that is still open; a decided,
  // converted or withdrawn application is read-only for them.
  if (!["draft", "submitted", "under_review", "additional_docs_requested"].includes(application.status)) {
    return candidateJson(auth, { error: "candidature_non_modifiable" }, { status: 409 });
  }

  // Mise à jour du brouillon
  if (form_data !== undefined) {
    const { data: updated, error: updateError } = await supabaseAdmin.from("applications")
      .update({ form_data })
      .eq("id", id)
      .eq("candidate_id", user.id)
      .select("id, form_data, updated_at")
      .maybeSingle();

    if (updateError) return candidateJson(auth, { error: "mise_a_jour_impossible" }, { status: 500 });
    if (!updated) return candidateJson(auth, { error: "candidature_non_modifiable" }, { status: 409 });

    return candidateJson(auth, { application: updated });
  }

  return candidateJson(auth, { error: "action_inconnue" }, { status: 400 });
}

/**
 * DELETE /api/admissions/candidates/me/applications/[id]
 * Retire/supprime une candidature (seulement si brouillon ou retirée).
 */
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const auth = await resolveCandidateSession(request);
  if (!auth.ok) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  const { user, accessToken } = auth;

  const rl = applyRateLimit(request, { max: 5, windowMs: 60_000, keyPrefix: "candidate:application:delete" });
  if (!rl.allowed) return candidateJson(auth, { error: "trop_de_requetes" }, { status: 429 });

  const supabaseAdmin = createServerSupabase(accessToken);

  const { data: application, error: appError } = await supabaseAdmin.from("applications")
    .select("id, status")
    .eq("id", id)
    .eq("candidate_id", user.id)
    .maybeSingle();

  if (appError) return candidateJson(auth, { error: "erreur_base" }, { status: 500 });
  if (!application) return candidateJson(auth, { error: "candidature_introuvable" }, { status: 404 });

  // Seules les brouillons ou candidatures retirées peuvent être supprimées
  // Le candidat ne peut pas supprimer, seulement "retirer" (withdrawn)
  if (!canTransitionApplication("candidate", application.status, "withdrawn")) {
    return candidateJson(auth, { error: "suppression_interdite" }, { status: 400 });
  }

  const { data: withdrawn, error: updateError } = await supabaseAdmin.from("applications")
    .update({ status: "withdrawn" })
    .eq("id", id)
    .eq("candidate_id", user.id)
    .select("id")
    .maybeSingle();
  if (updateError) return candidateJson(auth, { error: "suppression_impossible" }, { status: 500 });
  if (!withdrawn) return candidateJson(auth, { error: "candidature_non_modifiable" }, { status: 409 });

  return candidateJson(auth, { ok: true });
}
