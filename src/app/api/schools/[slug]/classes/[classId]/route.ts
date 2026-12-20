import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ slug: string; classId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LEVELS = new Set(["maternelle", "primaire", "college", "lycee", "universite"]);
const DEPARTMENTS = new Set([
  "Mathématiques", "Physique", "Chimie", "Biologie", "Géologie", "Informatique",
  "Médecine", "Pharmacie", "Odontologie", "Sciences infirmières", "Sage-femme", "Santé publique",
  "Génie civil", "Génie électrique", "Génie mécanique", "Génie informatique", "Télécommunications",
  "Sociologie", "Psychologie", "Histoire", "Géographie", "Sciences de l'information et de la communication",
  "Lettres modernes", "Anglais", "Langues nationales", "Droit privé", "Droit public", "Relations internationales",
  "Économie", "Gestion", "Comptabilité-Finance", "Agronomie", "Foresterie", "Sciences vétérinaires",
  "Sciences de l'éducation", "Formation des enseignants", "Génie minier", "Sciences de l'environnement",
]);

async function authorize(request: NextRequest, slug: string) {
  const result = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!result.ok) return { response: NextResponse.json({ error: result.error }, { status: result.status }) };
  if (!roleCanAccess(result.access.role, "academic_write")) {
    return { response: NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 }) };
  }
  return { access: result.access };
}

export async function GET(request: NextRequest, context: Context) {
  const { slug, classId } = await context.params;
  if (!UUID.test(classId)) return NextResponse.json({ error: "classe_invalide" }, { status: 400 });
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  const { data, error } = await access.supabase.from("classes")
    .select("id,nom,niveau,option,departement,archived_at,is_demo,created_at")
    .eq("id", classId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).maybeSingle();
  if (error) return NextResponse.json({ error: "classe_indisponible" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "classe_introuvable" }, { status: 404 });

  const response = NextResponse.json({ classroom: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, classId } = await context.params;
  if (!UUID.test(classId)) return NextResponse.json({ error: "classe_invalide" }, { status: 400 });
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  const rateLimit = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:classes:patch" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;

  const { data: current, error: currentError } = await access.supabase.from("classes")
    .select("id,nom,niveau,option,departement,archived_at,is_demo")
    .eq("id", classId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).maybeSingle();
  if (currentError) return NextResponse.json({ error: "classe_indisponible" }, { status: 500 });
  if (!current) return NextResponse.json({ error: "classe_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};
  if (body.nom !== undefined) {
    if (typeof body.nom !== "string" || !body.nom.trim() || body.nom.trim().length > 120) {
      return NextResponse.json({ error: "nom_invalide" }, { status: 400 });
    }
    changes.nom = body.nom.trim();
  }
  if (body.niveau !== undefined) {
    if (body.niveau === null || body.niveau === "") changes.niveau = null;
    else if (typeof body.niveau === "string" && LEVELS.has(body.niveau)) changes.niveau = body.niveau;
    else return NextResponse.json({ error: "niveau_invalide" }, { status: 400 });
  }
  if (body.option !== undefined) {
    if (body.option === null || body.option === "") changes.option = null;
    else if (typeof body.option === "string" && body.option.trim().length <= 120) changes.option = body.option.trim();
    else return NextResponse.json({ error: "option_invalide" }, { status: 400 });
  }
  if (body.departement !== undefined) {
    if (body.departement === null || body.departement === "") changes.departement = null;
    else if (typeof body.departement === "string" && DEPARTMENTS.has(body.departement.trim())) changes.departement = body.departement.trim();
    else return NextResponse.json({ error: "departement_invalide" }, { status: 400 });
  }
  if (body.archived !== undefined) {
    if (typeof body.archived !== "boolean") return NextResponse.json({ error: "statut_invalide" }, { status: 400 });
    changes.archived_at = body.archived ? new Date().toISOString() : null;
  }
  if (Object.keys(changes).length === 0) return NextResponse.json({ error: "aucune_modification" }, { status: 400 });

  const { data, error } = await access.supabase.from("classes").update(changes)
    .eq("id", classId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo)
    .select("id,nom,niveau,option,departement,archived_at,is_demo,created_at").single();
  if (error) return NextResponse.json({ error: "modification_classe_impossible" }, { status: 500 });

  const response = NextResponse.json({ classroom: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, classId } = await context.params;
  if (!UUID.test(classId)) return NextResponse.json({ error: "classe_invalide" }, { status: 400 });
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  const rateLimit = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:classes:delete" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { count } = await access.supabase.from("students")
    .select("id", { count: "exact", head: true }).eq("classe_id", classId).eq("school_id", access.school.id);
  if ((count ?? 0) > 0) {
    return NextResponse.json({ error: "suppression_historique_interdite", hint: "archivez_la_classe" }, { status: 409 });
  }

  const { error } = await access.supabase.from("classes").delete()
    .eq("id", classId).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo);
  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  const response = NextResponse.json({ ok: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
