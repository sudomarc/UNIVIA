import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";
import { canPublishAnnouncement, checkAnnouncementInput } from "@/lib/director-decisions";

type Context = { params: Promise<{ slug: string }> };
const COLUMNS = "id,school_id,title,body,audience,status,published_by,published_at,archived_at,created_at";

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

/**
 * Annonces école (#534) : la Direction publie, le personnel lit,
 * archivage motivé par l'état, jamais de suppression.
 * Repli 503 tant que la migration 20261228000001 n'est pas appliquée.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, ["school_read"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  const { data, error } = await access.supabase
    .from("school_announcements").select(COLUMNS)
    .eq("school_id", access.school.id).eq("status", "published")
    .order("published_at", { ascending: false }).limit(100);
  if (error) {
    const missing = isMissingTable(error.code);
    return tenantJson(access, { error: missing ? "fonctionnalite_non_deployee" : "annonces_indisponibles" }, { status: missing ? 503 : 500 });
  }
  return tenantJson(access, { announcements: data ?? [] });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, ["school_read"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!canPublishAnnouncement(access.role)) {
    return tenantJson(access, { error: "publication_reservee_direction" }, { status: 403 });
  }
  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:announcements:create" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });
  const checked = checkAnnouncementInput(body);
  if (!checked.ok) return tenantJson(access, { error: checked.error }, { status: 400 });
  const { data, error } = await access.supabase
    .from("school_announcements")
    .insert({
      school_id: access.school.id,
      title: checked.input.title,
      body: checked.input.body,
      audience: checked.input.audience,
      published_by: access.userId,
    })
    .select(COLUMNS).single();
  if (error) {
    const missing = isMissingTable(error.code);
    return tenantJson(access, { error: missing ? "fonctionnalite_non_deployee" : "annonce_non_publiee" }, { status: missing ? 503 : 500 });
  }
  return tenantJson(access, { announcement: data }, { status: 201 });
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, ["school_read"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!canPublishAnnouncement(access.role)) {
    return tenantJson(access, { error: "publication_reservee_direction" }, { status: 403 });
  }
  const body = await readObjectBody(request);
  if (!body || typeof body.announcement_id !== "string" || !UUID_PATTERN.test(body.announcement_id)) {
    return tenantJson(access, { error: "annonce_invalide" }, { status: 400 });
  }
  const { data, error } = await access.supabase
    .from("school_announcements")
    .update({ status: "archived", archived_at: new Date().toISOString() })
    .eq("id", body.announcement_id).eq("school_id", access.school.id).eq("status", "published")
    .select(COLUMNS).maybeSingle();
  if (error || !data) {
    const missing = error ? isMissingTable(error.code) : false;
    return tenantJson(access, { error: missing ? "fonctionnalite_non_deployee" : "annonce_introuvable" }, { status: missing ? 503 : 404 });
  }
  return tenantJson(access, { announcement: data });
}
