import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
  textValue,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string; groupId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug, groupId } = await context.params;
  if (!UUID_PATTERN.test(groupId)) return new Response(JSON.stringify({ error: "groupe_invalide" }), { status: 400, headers: { "content-type": "application/json" } });

  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:student-groups:get" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const { data, error } = await access.supabase.from("student_groups")
    .select("id,academic_year_id,program_id,level_id,curriculum_version_id,code,name,capacity,is_active,created_at")
    .eq("id", groupId).eq("school_id", access.school.id).maybeSingle();
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!data) return tenantJson(access, { error: "groupe_introuvable" }, { status: 404 });

  return tenantJson(access, { student_group: data });
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, groupId } = await context.params;
  if (!UUID_PATTERN.test(groupId)) return new Response(JSON.stringify({ error: "groupe_invalide" }), { status: 400, headers: { "content-type": "application/json" } });

  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:student-groups:patch" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const { data: current, error: curErr } = await access.supabase.from("student_groups")
    .select("id,code,name,capacity,is_active").eq("id", groupId).eq("school_id", access.school.id).maybeSingle();
  if (curErr) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!current) return tenantJson(access, { error: "groupe_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};

  if (body.code !== undefined) {
    const code = textValue(body.code, 24)?.toUpperCase() ?? "";
    if (!/^[A-Z0-9_-]{1,24}$/.test(code)) return tenantJson(access, { error: "code_invalide" }, { status: 400 });
    changes.code = code;
  }
  if (body.name !== undefined) {
    const name = textValue(body.name, 160) ?? "";
    if (!name) return tenantJson(access, { error: "nom_invalide" }, { status: 400 });
    changes.name = name;
  }
  if (body.capacity !== undefined) {
    if (body.capacity === null || body.capacity === "") changes.capacity = null;
    else {
      const cap = Number(body.capacity);
      if (!Number.isInteger(cap) || cap <= 0 || cap > 10000) return tenantJson(access, { error: "capacite_invalide" }, { status: 400 });
      changes.capacity = cap;
    }
  }
  if (body.is_active !== undefined) {
    if (typeof body.is_active !== "boolean") return tenantJson(access, { error: "statut_invalide" }, { status: 400 });
    changes.is_active = body.is_active;
  }

  if (Object.keys(changes).length === 0) return tenantJson(access, { error: "aucune_modification" }, { status: 400 });

  const { data, error } = await access.supabase.from("student_groups").update(changes)
    .eq("id", groupId).eq("school_id", access.school.id)
    .select("id,academic_year_id,program_id,level_id,curriculum_version_id,code,name,capacity,is_active,created_at").single();
  if (error) return tenantJson(access, { error: "modification_impossible" }, { status: 500 });

  return tenantJson(access, { student_group: data });
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, groupId } = await context.params;
  if (!UUID_PATTERN.test(groupId)) return new Response(JSON.stringify({ error: "groupe_invalide" }), { status: 400, headers: { "content-type": "application/json" } });

  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:student-groups:delete" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const { count } = await access.supabase.from("student_group_memberships")
    .select("id", { count: "exact", head: true }).eq("student_group_id", groupId).eq("school_id", access.school.id);
  if ((count ?? 0) > 0) return tenantJson(access, { error: "groupe_avec_membres" }, { status: 409 });

  const { error } = await access.supabase.from("student_groups").delete().eq("id", groupId).eq("school_id", access.school.id);
  if (error) return tenantJson(access, { error: "suppression_impossible" }, { status: 500 });

  return tenantJson(access, { ok: true });
}
