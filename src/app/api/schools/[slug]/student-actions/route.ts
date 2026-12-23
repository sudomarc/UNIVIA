import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase, requestAccessToken } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { resolvePortalStudent } from "@/lib/student-portal";
import { READ_ONLY_ERROR } from "@/lib/action-requests";

type Context = { params: Promise<{ slug: string }> };

const COLUMNS =
  "id,school_id,type,status,requester_user_id,requester_role,handler_role,student_id,title,details,amount_gnf,attachment_ref,decision_reason,decided_at,created_at,updated_at";

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205" || code === "42703" || code === "PGRST204";
}

/**
 * Demandes étudiant — lecture seule (décision Patrick, 2026-12-23, #595).
 * GET   : mes anciennes demandes uniquement (consultation).
 * POST  : refus explicite 403 — aucune création depuis le web
 *         (attestation, justificatif, paiement déclaré, contestation,
 *         option, rendez-vous se font au guichet, l'école saisit).
 * PATCH : refus explicite 403 — pas d'annulation non plus.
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


/** Lecture seule : refus explicite, avant toute écriture. */
function readOnlyRefusal() {
  return NextResponse.json({ error: READ_ONLY_ERROR }, { status: 403 });
}

export async function POST() {
  return readOnlyRefusal();
}

export async function PATCH() {
  return readOnlyRefusal();
}
