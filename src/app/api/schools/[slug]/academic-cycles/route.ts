import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { isStructureModel } from "@/lib/academic-structure";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
  textValue,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:academic-cycles" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const { data, error } = await access.supabase.from("academic_cycles")
    .select("id,code,name,structure_model,sort_order,is_active,created_at")
    .eq("school_id", access.school.id)
    .order("sort_order")
    .order("name");
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  return tenantJson(access, { academic_cycles: data ?? [] });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:academic-cycles:create" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const code = textValue(body.code, 16)?.toUpperCase() ?? "";
  const name = textValue(body.name, 160) ?? "";
  const structure_model = body.structure_model === undefined || body.structure_model === null || body.structure_model === ""
    ? null
    : body.structure_model;
  const sort_order = body.sort_order === undefined ? 0 : Number(body.sort_order);

  if (!/^[A-Z0-9_-]{2,16}$/.test(code) || name.length < 2 ||
      (structure_model !== null && !isStructureModel(structure_model)) ||
      !Number.isInteger(sort_order) || sort_order < 0 || sort_order > 1000) {
    return tenantJson(access, { error: "champs_invalides" }, { status: 400 });
  }

  const { data, error } = await access.supabase.from("academic_cycles").insert({
    school_id: access.school.id,
    code,
    name,
    structure_model,
    sort_order,
  }).select("id,code,name,structure_model,sort_order,is_active,created_at").single();

  if (error) {
    return tenantJson(access, {
      error: error.code === "23505" ? "cycle_deja_existant" : "creation_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }
  return tenantJson(access, { academic_cycle: data }, { status: 201 });
}
