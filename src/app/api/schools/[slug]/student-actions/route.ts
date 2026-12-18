import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase, requestAccessToken } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { resolvePortalStudent } from "@/lib/student-portal";
import { checkStudentActionInput } from "@/lib/student-actions";
import { checkActionDecision } from "@/lib/action-requests";

type Context = { params: Promise<{ slug: string }> };

const COLUMNS =
  "id,school_id,type,status,requester_user_id,requester_role,handler_role,student_id,title,details,amount_gnf,attachment_ref,decision_reason,decided_at,created_at,updated_at";

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205" || code === "42703" || code === "PGRST204";
}

/**
 * Actions étudiant (#538) sur le moteur #533.
 * GET   : mes demandes uniquement.
 * POST  : créer une demande (attestation, justificatif, paiement
 *         déclaré, contestation, option, rendez-vous), routée vers
 *         scolarité/comptabilité, idempotente.
 * PATCH : annuler ma propre demande en attente.
 * Identité depuis le lien compte ↔ étudiant ; repli 503 pré-migration.
 */
async function resolveStudent(request: NextRequest, slug: string) {
  const token = requestAccessToken(request);
  if (!token) return { ok: false as const, response: NextResponse.json({ error: "session_requise" }, { status: 401 }) };
  const supabase = createServerSupabase(token);
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return { ok: false as const, response: NextResponse.json({ error: "session_invalide" }, { status: 401 }) };
  }
  const { data: school, error: schoolError } = await supabase
    .from("schools").select("id,name,slug").eq("slug", slug).maybeSingle();
  if (schoolError) return { ok: false as const, response: NextResponse.json({ error: "etablissement_indisponible" }, { status: 500 }) };
  if (!school) return { ok: false as const, response: NextResponse.json({ error: "etablissement_introuvable" }, { status: 404 }) };
  const { data: link, error: linkError } = await supabase
    .from("student_account_links")
    .select("school_id,student_id,user_id,status")
    .eq("school_id", school.id).eq("user_id", user.id).eq("status", "active")
    .maybeSingle();
  if (linkError) {
    const missing = isMissingTable(linkError.code);
    return { ok: false as const, response: NextResponse.json({ error: missing ? "fonctionnalite_non_deployee" : "portail_indisponible" }, { status: missing ? 503 : 500 }) };
  }
  const resolved = resolvePortalStudent(link, request.nextUrl.searchParams.get("student_id"));
  if (!resolved.ok) {
    return { ok: false as const, response: NextResponse.json({ error: resolved.error }, { status: resolved.status }) };
  }
  return { ok: true as const, supabase, user, school, studentId: resolved.studentId };
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:student-actions" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  const auth = await resolveStudent(request, slug);
  if (!auth.ok) return auth.response;
  const { data, error } = await auth.supabase
    .from("action_requests").select(COLUMNS)
    .eq("school_id", auth.school.id)
    .eq("requester_user_id", auth.user.id)
    .order("created_at", { ascending: false }).limit(200);
  if (error) {
    const missing = isMissingTable(error.code);
    return NextResponse.json({ error: missing ? "fonctionnalite_non_deployee" : "demandes_indisponibles" }, { status: missing ? 503 : 500 });
  }
  return NextResponse.json({ requests: data ?? [] });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:student-actions:create" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  const auth = await resolveStudent(request, slug);
  if (!auth.ok) return auth.response;
  let body: Record<string, unknown> | null = null;
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed;
  } catch { body = null; }
  if (!body) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  if (typeof body.student_id === "string" && body.student_id !== auth.studentId) {
    return NextResponse.json({ error: "dossier_autre_etudiant_interdit" }, { status: 403 });
  }
  const checked = checkStudentActionInput(body);
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: checked.status });

  const { data, error } = await auth.supabase
    .from("action_requests")
    .insert({
      school_id: auth.school.id,
      type: checked.input.type,
      requester_user_id: auth.user.id,
      requester_role: "student",
      handler_role: checked.handler,
      student_id: auth.studentId,
      title: checked.input.title,
      details: checked.input.details,
      amount_gnf: checked.input.amountGnf,
      attachment_ref: checked.input.attachmentRef,
      idempotency_key: checked.input.idempotencyKey,
    })
    .select(COLUMNS).single();
  if (error) {
    if (error.code === "23505") {
      const { data: existing } = await auth.supabase
        .from("action_requests").select(COLUMNS)
        .eq("school_id", auth.school.id)
        .eq("requester_user_id", auth.user.id)
        .eq("idempotency_key", checked.input.idempotencyKey)
        .maybeSingle();
      if (existing) return NextResponse.json({ request: existing, replayed: true });
    }
    const missing = isMissingTable(error.code);
    return NextResponse.json({ error: missing ? "fonctionnalite_non_deployee" : "demande_non_enregistree" }, { status: missing ? 503 : 500 });
  }
  await auth.supabase.from("action_request_events").insert({
    school_id: auth.school.id, request_id: data.id,
    actor_user_id: auth.user.id, actor_role: "student",
    from_status: null, to_status: "pending",
  });
  return NextResponse.json({ request: data }, { status: 201 });
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:student-actions:cancel" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  const auth = await resolveStudent(request, slug);
  if (!auth.ok) return auth.response;
  let body: Record<string, unknown> | null = null;
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed;
  } catch { body = null; }
  if (!body || typeof body.request_id !== "string") {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const { data: current, error: readError } = await auth.supabase
    .from("action_requests").select(COLUMNS)
    .eq("id", body.request_id).eq("school_id", auth.school.id)
    .eq("requester_user_id", auth.user.id).maybeSingle();
  if (readError) {
    const missing = isMissingTable(readError.code);
    return NextResponse.json({ error: missing ? "fonctionnalite_non_deployee" : "demande_indisponible" }, { status: missing ? 503 : 500 });
  }
  if (!current) return NextResponse.json({ error: "demande_introuvable" }, { status: 404 });
  const checked = checkActionDecision({
    request: current, actorUserId: auth.user.id, actorRole: "student",
    decision: "cancelled", reason: body.reason,
  });
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: checked.status });
  const { data: updated, error: updateError } = await auth.supabase
    .from("action_requests")
    .update({ status: "cancelled", updated_at: new Date().toISOString() })
    .eq("id", current.id).eq("status", current.status)
    .select(COLUMNS).maybeSingle();
  if (updateError || !updated) return NextResponse.json({ error: "annulation_non_enregistree" }, { status: 409 });
  await auth.supabase.from("action_request_events").insert({
    school_id: auth.school.id, request_id: current.id,
    actor_user_id: auth.user.id, actor_role: "student",
    from_status: current.status, to_status: "cancelled",
  });
  return NextResponse.json({ request: updated });
}
