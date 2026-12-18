import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { authorizeAcademicRequestAny, tenantJson } from "@/lib/academic-route-auth";
import { scolariteQueueSummary, sortScolariteQueue } from "@/lib/scolarite-actions";

type Context = { params: Promise<{ slug: string }> };
const COLUMNS =
  "id,school_id,type,status,requester_user_id,requester_role,handler_role,student_id,title,details,amount_gnf,attachment_ref,created_at,updated_at";

/**
 * File de traitement Scolarité (#535) : demandes routées registrar,
 * triées par priorité puis ancienneté. Le traitement lui-même passe
 * par PATCH /action-requests (décision, motif, journal, outbox).
 * Repli 503 tant que la migration 20261228000000 n'est pas appliquée.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, ["academic_read"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:scolarite-queue" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  const { data, error } = await access.supabase
    .from("action_requests").select(COLUMNS)
    .eq("school_id", access.school.id)
    .eq("handler_role", "registrar")
    .in("status", ["pending", "in_review"])
    .order("created_at", { ascending: true }).limit(500);
  if (error) {
    const missing = error.code === "42P01" || error.code === "PGRST205";
    return tenantJson(access, { error: missing ? "fonctionnalite_non_deployee" : "file_indisponible" }, { status: missing ? 503 : 500 });
  }
  const rows = data ?? [];
  return tenantJson(access, { queue: sortScolariteQueue(rows), summary: scolariteQueueSummary(rows) });
}
