import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies, createServerSupabase } from "@/lib/auth";
import { resolveSignedInAccount } from "@/lib/account-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

async function requireDeveloper(request: NextRequest) {
  const account = await resolveSignedInAccount(
    requestAccessToken(request) ?? "",
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!account) return { response: NextResponse.json({ error: "session_invalide" }, { status: 401 }) };
  if (account.role !== "dev") {
    return { response: NextResponse.json({ error: "role_dev_requis" }, { status: 403 }) };
  }
  return { account };
}

export async function GET(request: NextRequest) {
  const guard = await requireDeveloper(request);
  if ("response" in guard) return guard.response;
  const token = guard.account.session?.access_token ?? requestAccessToken(request);
  const supabase = createServerSupabase(token ?? "");
  const { data: schools, error } = await supabase.from("schools")
    .select("id,name,slug,status,is_demo,created_at")
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ schools: schools ?? [] });
  if (guard.account.session) setSessionCookies(response, guard.account.session);
  return response;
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

    await admin.from("audit_logs").insert({
      school_id: id,
      actor_id: guard.account.user.id,
      actor_role: "dev",
      action: "INSERT",
      entity_table: "schools",
      entity_id: id,
      new_data: { name, slug, is_demo: false },
    });

    const response = NextResponse.json({ school }, { status: 201 });
    if (guard.account.session) setSessionCookies(response, guard.account.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}
