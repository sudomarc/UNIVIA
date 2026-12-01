import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ slug: string }> };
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
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  const { data, error } = await access.supabase.from("classes")
    .select("id,nom,niveau,option,departement,archived_at,is_demo,created_at")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .order("nom");
  if (error) return NextResponse.json({ error: "classes_indisponibles" }, { status: 500 });

  const response = NextResponse.json({ classes: data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  const rateLimit = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:classes:create" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as { nom?: unknown; niveau?: unknown; option?: unknown; departement?: unknown };
  const nom = typeof body.nom === "string" ? body.nom.trim() : "";
  const niveau = body.niveau === undefined || body.niveau === null || body.niveau === "" ? null
    : typeof body.niveau === "string" && LEVELS.has(body.niveau) ? body.niveau : undefined;
  const option = body.option === undefined || body.option === null || body.option === "" ? null
    : typeof body.option === "string" && body.option.trim().length <= 120 ? body.option.trim() : undefined;
  const departement = body.departement === undefined || body.departement === null || body.departement === "" ? null
    : typeof body.departement === "string" && DEPARTMENTS.has(body.departement.trim()) ? body.departement.trim() : undefined;
  if (!nom || nom.length > 120 || niveau === undefined || option === undefined || departement === undefined ||
      (departement !== null && niveau !== "universite")) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const { data, error } = await access.supabase.from("classes").insert({
    school_id: access.school.id,
    nom,
    niveau,
    option,
    departement,
    is_demo: access.school.is_demo,
  }).select("id,nom,niveau,option,departement,archived_at,is_demo,created_at").single();

  if (error) {
    return NextResponse.json({
      error: error.code === "23505" ? "classe_deja_existante" : "creation_classe_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }

  const response = NextResponse.json({ classroom: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
