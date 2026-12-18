import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { candidateJson, resolveCandidateSession } from "@/lib/candidate-auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { candidateOwnsApplication, checkCandidateActionInput } from "@/lib/candidate-actions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COLUMNS =
  "id,school_id,type,status,requester_user_id,requester_role,handler_role,title,details,amount_gnf,attachment_ref,decision_reason,decided_at,created_at,updated_at";

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

/**
 * Actions candidat (#539) sur le moteur #533.
 * GET  : mes demandes.
 * POST : compléter le dossier, déclarer les frais ou demander un
 *        rendez-vous, pour une de mes candidatures uniquement.
 * Repli 503 tant que la migration 20261228000000 n'est pas appliquée.
 */
export async function GET(request: NextRequest) {
  const auth = await resolveCandidateSession(request);
  if (!auth.ok) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "candidate:actions" });
  if (!rl.allowed) return candidateJson(auth, { error: "trop_de_requetes" }, { status: 429 });
  const supabase = createServerSupabase(auth.accessToken);
  const { data, error } = await supabase
    .from("action_requests").select(COLUMNS)
    .eq("requester_user_id", auth.user.id)
    .order("created_at", { ascending: false }).limit(100);
  if (error) {
    const missing = isMissingTable(error.code);
    return candidateJson(auth, { error: missing ? "fonctionnalite_non_deployee" : "demandes_indisponibles" }, { status: missing ? 503 : 500 });
  }
  return candidateJson(auth, { requests: data ?? [] });
}

export async function POST(request: NextRequest) {
  const auth = await resolveCandidateSession(request);
  if (!auth.ok) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "candidate:actions:create" });
  if (!rl.allowed) return candidateJson(auth, { error: "trop_de_requetes" }, { status: 429 });
  let body: Record<string, unknown> | null = null;
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed;
  } catch { body = null; }
  if (!body || typeof body.application_id !== "string" || !UUID.test(body.application_id)) {
    return candidateJson(auth, { error: "candidature_invalide" }, { status: 400 });
  }
  const checked = checkCandidateActionInput(body);
  if (!checked.ok) return candidateJson(auth, { error: checked.error }, { status: checked.status });

  const supabase = createServerSupabase(auth.accessToken);
  const { data: application, error: appError } = await supabase
    .from("applications").select("id,candidate_id,school_id,status")
    .eq("id", body.application_id).maybeSingle();
  if (appError) return candidateJson(auth, { error: "candidature_indisponible" }, { status: 500 });
  if (!candidateOwnsApplication(application, auth.user.id)) {
    return candidateJson(auth, { error: "candidature_autre_candidat_interdite" }, { status: 403 });
  }

  const { data, error } = await supabase
    .from("action_requests")
    .insert({
      school_id: application!.school_id,
      type: checked.input.type,
      requester_user_id: auth.user.id,
      requester_role: "candidate",
      handler_role: checked.handler,
      title: checked.input.title,
      details: checked.input.details,
      amount_gnf: checked.input.amountGnf,
      attachment_ref: checked.input.attachmentRef,
      idempotency_key: checked.input.idempotencyKey,
    })
    .select(COLUMNS).single();
  if (error) {
    if (error.code === "23505") {
      const { data: existing } = await supabase
        .from("action_requests").select(COLUMNS)
        .eq("requester_user_id", auth.user.id)
        .eq("idempotency_key", checked.input.idempotencyKey)
        .maybeSingle();
      if (existing) return candidateJson(auth, { request: existing, replayed: true });
    }
    const missing = isMissingTable(error.code);
    return candidateJson(auth, { error: missing ? "fonctionnalite_non_deployee" : "demande_non_enregistree" }, { status: missing ? 503 : 500 });
  }
  await supabase.from("action_request_events").insert({
    school_id: application!.school_id, request_id: data.id,
    actor_user_id: auth.user.id, actor_role: "candidate",
    from_status: null, to_status: "pending",
  });
  return candidateJson(auth, { request: data }, { status: 201 });
}
