import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";
import {
  actionDecisionEvent,
  checkActionDecision,
  checkActionRequestInput,
  inboxForRole,
  myRequests,
} from "@/lib/action-requests";
import { emitNotificationFromServer } from "@/lib/notification-outbox-server";
import type { SchoolAccess } from "@/lib/school-access";

type Context = { params: Promise<{ slug: string }> };

const COLUMNS =
  "id,school_id,type,status,requester_user_id,requester_role,handler_role,student_id,title,details,amount_gnf,attachment_ref,decision_reason,decided_by,decided_at,created_at,updated_at";

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205" || code === "42703" || code === "PGRST204";
}

/**
 * Boîte d'actions du personnel (#533).
 * GET   : file du rôle traitant (en attente/en cours) + mes demandes.
 * POST  : créer une demande routée vers le rôle traitant du catalogue
 *         (enseignant → scolarité/direction, etc.), idempotente.
 * PATCH : décider (unitaire ou lot request_ids[] #589),
 *         terminer) ou annuler sa propre demande ; journal append-only
 *         et notification outbox au demandeur, aucun envoi réel.
 * Repli 503 tant que la migration 20261228000000 n'est pas appliquée.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "school_read",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "tenant:action-requests",
  });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const { data, error } = await access.supabase
    .from("action_requests")
    .select(COLUMNS)
    .eq("school_id", access.school.id)
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) {
    const missing = isMissingTable(error.code);
    return tenantJson(
      access,
      { error: missing ? "fonctionnalite_non_deployee" : "demandes_indisponibles" },
      { status: missing ? 503 : 500 }
    );
  }
  const rows = data ?? [];
  return tenantJson(access, {
    inbox: inboxForRole(rows, access.role),
    mine: myRequests(rows, access.userId),
  });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, ["school_read"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:action-requests:create",
  });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const checked = checkActionRequestInput(body, access.role);
  if (!checked.ok) return tenantJson(access, { error: checked.error }, { status: checked.status });

  const { data, error } = await access.supabase
    .from("action_requests")
    .insert({
      school_id: access.school.id,
      type: checked.input.type,
      requester_user_id: access.userId,
      requester_role: access.role,
      handler_role: checked.handler,
      title: checked.input.title,
      details: checked.input.details,
      amount_gnf: checked.input.amountGnf,
      attachment_ref: checked.input.attachmentRef,
      idempotency_key: checked.input.idempotencyKey,
    })
    .select(COLUMNS)
    .single();
  if (error) {
    if (error.code === "23505") {
      // Rejeu idempotent : la demande existe déjà, on la renvoie.
      const { data: existing } = await access.supabase
        .from("action_requests")
        .select(COLUMNS)
        .eq("school_id", access.school.id)
        .eq("requester_user_id", access.userId)
        .eq("idempotency_key", checked.input.idempotencyKey)
        .maybeSingle();
      if (existing) return tenantJson(access, { request: existing, replayed: true });
    }
    const missing = isMissingTable(error.code);
    return tenantJson(
      access,
      { error: missing ? "fonctionnalite_non_deployee" : "demande_non_enregistree" },
      { status: missing ? 503 : 500 }
    );
  }

  await access.supabase.from("action_request_events").insert({
    school_id: access.school.id,
    request_id: data.id,
    actor_user_id: access.userId,
    actor_role: access.role,
    from_status: null,
    to_status: "pending",
  });

  return tenantJson(access, { request: data }, { status: 201 });
}

type DecideResult =
  | { ok: true; request: Record<string, unknown> }
  | { ok: false; error: string; status: number };

/**
 * Décide UNE demande, tenant-scopée : lecture et écriture filtrées par
 * school_id, transition gardée par le statut courant, journal
 * append-only, outbox au demandeur (aucun envoi réel). Réutilisée par
 * la décision unitaire et par l'action de masse (#589), qui rapporte
 * chaque ligne séparément — jamais d'échec silencieux, jamais de
 * traversée d'établissement.
 */
async function decideOne(
  access: SchoolAccess,
  requestId: string,
  decision: unknown,
  reason: unknown
): Promise<DecideResult> {
  const { data: current, error: readError } = await access.supabase
    .from("action_requests")
    .select(COLUMNS)
    .eq("id", requestId)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (readError) {
    const missing = isMissingTable(readError.code);
    return {
      ok: false,
      error: missing ? "fonctionnalite_non_deployee" : "demande_indisponible",
      status: missing ? 503 : 500,
    };
  }
  if (!current) return { ok: false, error: "demande_introuvable", status: 404 };

  const checked = checkActionDecision({
    request: current,
    actorUserId: access.userId,
    actorRole: access.role,
    decision,
    reason,
  });
  if (!checked.ok) return { ok: false, error: checked.error, status: checked.status };

  const decided = ["approved", "rejected", "completed"].includes(checked.to);
  const { data: updated, error: updateError } = await access.supabase
    .from("action_requests")
    .update({
      status: checked.to,
      decision_reason: checked.reason,
      decided_by: decided ? access.userId : current.decided_by,
      decided_at: decided ? new Date().toISOString() : current.decided_at,
      updated_at: new Date().toISOString(),
    })
    .eq("id", requestId)
    .eq("school_id", access.school.id)
    .eq("status", current.status)
    .select(COLUMNS)
    .maybeSingle();
  if (updateError || !updated) {
    return { ok: false, error: "decision_non_enregistree", status: 409 };
  }

  await access.supabase.from("action_request_events").insert({
    school_id: access.school.id,
    request_id: requestId,
    actor_user_id: access.userId,
    actor_role: access.role,
    from_status: current.status,
    to_status: checked.to,
    reason: checked.reason,
  });

  if (current.requester_user_id !== access.userId) {
    try {
      await emitNotificationFromServer({
        schoolId: access.school.id,
        schoolSlug: access.school.slug,
        recipientUserId: current.requester_user_id,
        event: actionDecisionEvent({
          requestId,
          type: current.type,
          status: checked.to,
          schoolSlug: access.school.slug,
        }),
      });
    } catch {
      // L'outbox indisponible ne doit pas annuler une décision confirmée.
    }
  }
  return { ok: true, request: updated as Record<string, unknown> };
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, ["school_read"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:action-requests:decide",
  });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  // Action de masse (#589) : request_ids[], plafond dur, annulation
  // exclue, résultat détaillé ligne par ligne.
  if (Array.isArray(body.request_ids)) {
    const ids = [...new Set(body.request_ids.filter((id): id is string => typeof id === "string"))];
    if (ids.length === 0 || ids.length > 50) {
      return tenantJson(access, { error: "lot_invalide" }, { status: 400 });
    }
    if (body.decision === "cancelled") {
      return tenantJson(access, { error: "annulation_individuelle_uniquement" }, { status: 400 });
    }
    const results: { id: string; ok: boolean; error?: string; status?: unknown }[] = [];
    for (const id of ids) {
      if (!UUID_PATTERN.test(id)) {
        results.push({ id, ok: false, error: "demande_invalide" });
        continue;
      }
      const line = await decideOne(access, id, body.decision, body.reason);
      results.push(
        line.ok
          ? { id, ok: true, status: line.request.status }
          : { id, ok: false, error: line.error }
      );
    }
    return tenantJson(access, { results });
  }

  const requestId = typeof body.request_id === "string" ? body.request_id : "";
  if (!UUID_PATTERN.test(requestId)) {
    return tenantJson(access, { error: "demande_invalide" }, { status: 400 });
  }
  const line = await decideOne(access, requestId, body.decision, body.reason);
  if (!line.ok) return tenantJson(access, { error: line.error }, { status: line.status });
  return tenantJson(access, { request: line.request });
}
