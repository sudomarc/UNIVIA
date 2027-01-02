import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { requirePlatformApiActor } from "@/lib/platform-service-auth";
import { parsePlatformSchoolPatch } from "@/lib/platform-school-validation";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ schoolId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: NextRequest, context: Context) {
  const { schoolId } = await context.params;
  if (!UUID.test(schoolId)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }

  const guard = await requirePlatformApiActor(request);
  if ("response" in guard) return guard.response;

  const rateLimit = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "platform:schools:update",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const parsed = parsePlatformSchoolPatch(payload);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const changes = parsed.value;

  try {
    const admin = createSupabaseAdmin();
    const { data: current, error: lookupError } = await admin.from("schools")
      .select("id,name,slug,status,is_demo,created_at")
      .eq("id", schoolId)
      .maybeSingle();
    if (lookupError) {
      return NextResponse.json({ error: "mise_a_jour_etablissement_impossible" }, { status: 500 });
    }
    if (!current) {
      return NextResponse.json({ error: "etablissement_introuvable" }, { status: 404 });
    }

    const nextName = changes.name ?? current.name;
    const nextStatus = changes.status ?? current.status;
    if (nextName === current.name && nextStatus === current.status) {
      const response = NextResponse.json({ school: current, audit_warning: false });
      if (guard.actor.kind === "developer" && guard.actor.session) {
        setSessionCookies(response, guard.actor.session);
      }
      return response;
    }

    const { data: school, error: updateError } = await admin.from("schools")
      .update(changes)
      .eq("id", schoolId)
      .select("id,name,slug,status,is_demo,created_at")
      .single();
    if (updateError || !school) {
      return NextResponse.json({ error: "mise_a_jour_etablissement_impossible" }, { status: 500 });
    }

    const { error: auditError } = await admin.from("audit_logs").insert({
      school_id: schoolId,
      actor_id: guard.actor.id,
      actor_role: guard.actor.role,
      action: "UPDATE",
      entity_table: "schools",
      entity_id: schoolId,
      old_data: { name: current.name, status: current.status },
      new_data: { name: school.name, status: school.status },
    });

    const response = NextResponse.json({ school, audit_warning: Boolean(auditError) });
    if (guard.actor.kind === "developer" && guard.actor.session) {
      setSessionCookies(response, guard.actor.session);
    }
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}
