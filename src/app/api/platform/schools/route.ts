
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { requirePlatformApiActor, type PlatformApiActor } from "@/lib/platform-service-auth";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function applySession(response: NextResponse, actor: PlatformApiActor) {
  if (actor.kind === "developer" && actor.session) {
    setSessionCookies(response, actor.session);
  }
  return response;
}

export async function GET(request: NextRequest) {
  const guard = await requirePlatformApiActor(request);
  if ("response" in guard) return guard.response;

  try {
    const admin = createSupabaseAdmin();
    const schools: Array<{
      id: string;
      name: string;
      slug: string;
      status: string;
      is_demo: boolean;
      created_at: string;
    }> = [];

    for (let page = 0; page < 20; page += 1) {
      const { data, error } = await admin.from("schools")
        .select("id,name,slug,status,is_demo,created_at")
        .order("id", { ascending: true })
        .range(page * 1000, page * 1000 + 999);
      if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
      const batch = data ?? [];
      schools.push(...batch);
      if (batch.length < 1000) break;
    }

    if (guard.actor.kind === "service") {
      const { error: auditError } = await admin.from("audit_logs").insert({
        actor_id: null,
        actor_role: guard.actor.role,
        action: "PII_ACCESSED",
        entity_table: "schools",
        entity_id: null,
        new_data: { operation: "platform_schools_list" },
      });
      if (auditError) {
        return NextResponse.json({ error: "journalisation_indisponible" }, { status: 503 });
      }
    }

    return applySession(NextResponse.json({ schools }, {
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    }), guard.actor);
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const guard = await requirePlatformApiActor(request);
  if ("response" in guard) return guard.response;

  const rateLimit = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "platform:schools:create" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as { name?: unknown; slug?: unknown };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const slug = typeof body.slug === "string" ? body.slug.trim().toLowerCase() : "";
  const reserved = new Set([
    "login", "dashboard", "platform", "auth", "api", "scanner", "admin", "www",
    "accounting", "school-life", "team", "students", "classes", "teachers", "courses",
    "attendance", "privacy", "terms", "contact", "settings", "help", "about",
  ]);
  if (name.length < 2 || name.length > 160 || slug.length > 63 || !SLUG.test(slug) || reserved.has(slug)) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  try {
    const admin = createSupabaseAdmin();
    const id = randomUUID();
    const { data: school, error } = await admin.from("schools").insert({
      id,
      name,
      slug,
      status: "active",
      is_demo: false,
    }).select("id,name,slug,status,is_demo,created_at").single();

    if (error) {
      return NextResponse.json({
        error: error.code === "23505" ? "slug_deja_utilise" : "creation_etablissement_impossible",
      }, { status: error.code === "23505" ? 409 : 500 });
    }

    const { error: auditError } = await admin.from("audit_logs").insert({
      school_id: id,
      actor_id: guard.actor.id,
      actor_role: guard.actor.role,
      action: "INSERT",
      entity_table: "schools",
      entity_id: id,
      new_data: { name, slug, is_demo: false },
    });

    return applySession(
      NextResponse.json({ school, audit_warning: Boolean(auditError) }, { status: 201 }),
      guard.actor,
    );
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}
