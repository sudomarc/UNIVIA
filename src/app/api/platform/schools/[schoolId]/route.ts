import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { requirePlatformAccess, withActorSession } from "@/lib/platform-service-auth";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Renommer / archiver / réactiver une école (pont admin Carbone, phase 2).
 * Archiver = status "suspended" : les données sont conservées, aucune
 * suppression définitive d'école réelle n'est exposée par cette route.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ schoolId: string }> },
) {
  const guard = await requirePlatformAccess(request);
  if ("response" in guard) return guard.response;

  const rateLimit = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "platform:schools:patch",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const { schoolId } = await context.params;
  if (!UUID.test(schoolId)) {
    return NextResponse.json({ error: "ecole_introuvable" }, { status: 404 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as { name?: unknown; status?: unknown };
  const updates: { name?: string; status?: "active" | "suspended" } = {};
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length < 2 || name.length > 160) {
      return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
    }
    updates.name = name;
  }
  if (body.status !== undefined) {
    if (body.status !== "active" && body.status !== "suspended") {
      return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
    }
    updates.status = body.status;
  }
  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  try {
    const admin = createSupabaseAdmin();
    const { data: before, error: readError } = await admin
      .from("schools")
      .select("id,name,slug,status,is_demo,created_at")
      .eq("id", schoolId)
      .maybeSingle();
    if (readError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
    if (!before) return NextResponse.json({ error: "ecole_introuvable" }, { status: 404 });

    const { data: school, error } = await admin
      .from("schools")
      .update(updates)
      .eq("id", schoolId)
      .select("id,name,slug,status,is_demo,created_at")
      .single();
    if (error || !school) {
      return NextResponse.json({ error: "mise_a_jour_etablissement_impossible" }, { status: 500 });
    }

    const { error: auditError } = await admin.from("audit_logs").insert({
      school_id: schoolId,
      actor_id: guard.actor.userId,
      actor_role: guard.actor.role,
      action: "UPDATE",
      entity_table: "schools",
      entity_id: schoolId,
      old_data: { name: before.name, status: before.status },
      new_data: updates,
      reason: guard.actor.kind === "service" ? "Pont admin Carbone" : null,
    });

    return withActorSession(
      NextResponse.json({ school, audit_warning: Boolean(auditError) }),
      guard.actor,
    );
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}
