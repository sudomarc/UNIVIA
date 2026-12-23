import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string; membershipId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug, membershipId } = await context.params;
  if (!UUID_PATTERN.test(membershipId)) return new Response(JSON.stringify({ error: "affectation_invalide" }), { status: 400, headers: { "content-type": "application/json" } });

  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:group-memberships:get" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const { data, error } = await access.supabase.from("student_group_memberships")
    .select("id,group_id,student_id,administrative_enrollment_id,joined_at,left_at,created_at")
    .eq("id", membershipId).eq("school_id", access.school.id).maybeSingle();
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!data) return tenantJson(access, { error: "affectation_introuvable" }, { status: 404 });

  return tenantJson(access, { student_group_membership: data });
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, membershipId } = await context.params;
  if (!UUID_PATTERN.test(membershipId)) return new Response(JSON.stringify({ error: "affectation_invalide" }), { status: 400, headers: { "content-type": "application/json" } });

  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:group-memberships:patch" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const { data: current, error: curErr } = await access.supabase.from("student_group_memberships")
    .select("id,left_at").eq("id", membershipId).eq("school_id", access.school.id).maybeSingle();
  if (curErr) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!current) return tenantJson(access, { error: "affectation_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};
  if (body.left_at !== undefined) {
    if (body.left_at === null || body.left_at === "") changes.left_at = null;
    else if (typeof body.left_at === "string") changes.left_at = body.left_at;
    else return tenantJson(access, { error: "date_invalide" }, { status: 400 });
  }
  if (Object.keys(changes).length === 0) return tenantJson(access, { error: "aucune_modification" }, { status: 400 });

  const { data, error } = await access.supabase.from("student_group_memberships").update(changes)
    .eq("id", membershipId).eq("school_id", access.school.id)
    .select("id,group_id,student_id,administrative_enrollment_id,joined_at,left_at,created_at").single();
  if (error) return tenantJson(access, { error: "modification_impossible" }, { status: 500 });

  return tenantJson(access, { student_group_membership: data });
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, membershipId } = await context.params;
  if (!UUID_PATTERN.test(membershipId)) return new Response(JSON.stringify({ error: "affectation_invalide" }), { status: 400, headers: { "content-type": "application/json" } });

  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:group-memberships:delete" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const { error } = await access.supabase.from("student_group_memberships").delete().eq("id", membershipId).eq("school_id", access.school.id);
  if (error) return tenantJson(access, { error: "suppression_impossible" }, { status: 500 });

  return tenantJson(access, { ok: true });
}
