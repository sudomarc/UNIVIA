import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase, requestAccessToken } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

async function requireDeveloper(request: NextRequest) {
  const token = requestAccessToken(request);
  if (!token) return { response: NextResponse.json({ error: "session_requise" }, { status: 401 }) };
  const supabase = createServerSupabase(token);
  const { data: auth, error: authError } = await supabase.auth.getUser(token);
  if (authError || !auth.user) return { response: NextResponse.json({ error: "session_invalide" }, { status: 401 }) };
  const { data: role, error: roleError } = await supabase.from("app_user_roles")
    .select("role,is_active").eq("user_id", auth.user.id).maybeSingle();
  if (roleError || role?.role !== "dev" || role.is_active !== true) {
    return { response: NextResponse.json({ error: "role_dev_requis" }, { status: 403 }) };
  }
  return { user: auth.user };
}

export async function GET(request: NextRequest) {
  const guard = await requireDeveloper(request);
  if ("response" in guard) return guard.response;
  const supabase = createServerSupabase(requestAccessToken(request));
  const { data: schools, error } = await supabase.from("schools")
    .select("id,name,slug,status,is_demo,created_at")
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  return NextResponse.json({ schools: schools ?? [] });
}

export async function POST(request: NextRequest) {
  const guard = await requireDeveloper(request);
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
  const reserved = new Set(["login", "dashboard", "platform", "auth", "api", "scanner", "admin", "www"]);
  if (name.length < 2 || name.length > 160 || !SLUG.test(slug) || reserved.has(slug)) {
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

    await admin.from("audit_logs").insert({
      school_id: id,
      actor_id: guard.user.id,
      actor_role: "dev",
      action: "SCHOOL_CREATE",
      entity_table: "schools",
      entity_id: id,
      new_data: { name, slug, is_demo: false },
    });

    return NextResponse.json({ school }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}
