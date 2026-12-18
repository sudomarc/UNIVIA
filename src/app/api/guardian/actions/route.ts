import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase, requestAccessToken } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { guardianPortalEnabled } from "@/lib/guardian-portal";
import { checkGuardianActionInput } from "@/lib/guardian-actions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COLUMNS =
  "id,school_id,type,status,requester_user_id,requester_role,handler_role,student_id,title,details,amount_gnf,decision_reason,created_at,updated_at";

/**
 * Actions parent (#540) : module dormant, désactivé par défaut.
 * Sans activation serveur explicite, tout est refusé (403) avant
 * même l'authentification métier. Avec activation, lien actif
 * validé + consentement + périmètre communications exigés.
 */
export async function POST(request: NextRequest) {
  if (!guardianPortalEnabled()) {
    return NextResponse.json({ error: "module_dormant_desactive" }, { status: 403 });
  }
  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "guardian:actions:create" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  const token = requestAccessToken(request);
  if (!token) return NextResponse.json({ error: "session_requise" }, { status: 401 });
  const supabase = createServerSupabase(token);
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return NextResponse.json({ error: "session_invalide" }, { status: 401 });

  let body: Record<string, unknown> | null = null;
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed;
  } catch { body = null; }
  if (!body || typeof body.student_id !== "string" || !UUID.test(body.student_id)) {
    return NextResponse.json({ error: "eleve_invalide" }, { status: 400 });
  }

  const { data: link, error: linkError } = await supabase
    .from("guardian_links")
    .select("school_id,student_id,guardian_user_id,status,consent_status,allowed_scopes,validated_by")
    .eq("guardian_user_id", user.id)
    .eq("student_id", body.student_id)
    .eq("status", "active")
    .maybeSingle();
  if (linkError) {
    const missing = linkError.code === "42P01" || linkError.code === "PGRST205";
    return NextResponse.json({ error: missing ? "fonctionnalite_non_deployee" : "lien_indisponible" }, { status: missing ? 503 : 500 });
  }
  if (!link) return NextResponse.json({ error: "lien_parent_non_valide" }, { status: 403 });

  const checked = checkGuardianActionInput(
    body,
    link,
    { schoolId: link.school_id, studentId: link.student_id },
    true
  );
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: checked.status });

  const { data, error } = await supabase
    .from("action_requests")
    .insert({
      school_id: link.school_id,
      type: checked.input.type,
      requester_user_id: user.id,
      requester_role: "guardian",
      handler_role: checked.handler,
      student_id: link.student_id,
      title: checked.input.title,
      details: checked.input.details,
      amount_gnf: checked.input.amountGnf,
      attachment_ref: checked.input.attachmentRef,
      idempotency_key: checked.input.idempotencyKey,
    })
    .select(COLUMNS).single();
  if (error) {
    const missing = error.code === "42P01" || error.code === "PGRST205";
    return NextResponse.json({ error: missing ? "fonctionnalite_non_deployee" : "demande_non_enregistree" }, { status: missing ? 503 : 500 });
  }
  await supabase.from("action_request_events").insert({
    school_id: link.school_id, request_id: data.id,
    actor_user_id: user.id, actor_role: "guardian",
    from_status: null, to_status: "pending",
  });
  return NextResponse.json({ request: data }, { status: 201 });
}
