import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { isIsoDate } from "@/lib/dashboard";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_GNF_AMOUNT = 2_147_483_647;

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

  const { data, error } = await access.supabase.from("fees")
    .select("id,classe_id,libelle,annee_scolaire,montant_gnf,echeance,created_at")
    .eq("school_id", access.school.id)
    .order("annee_scolaire", { ascending: false })
    .order("libelle");
  if (error) return NextResponse.json({ error: "frais_indisponibles" }, { status: 500 });

  const response = NextResponse.json({ fees: data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;
  const { access } = guard;

  const rateLimit = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:school-life:fees" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as {
    classe_id?: unknown;
    libelle?: unknown;
    annee_scolaire?: unknown;
    montant_gnf?: unknown;
    echeance?: unknown;
  };
  if (typeof body.classe_id !== "string" || !UUID.test(body.classe_id) ||
      typeof body.libelle !== "string" || body.libelle.trim().length < 2 || body.libelle.trim().length > 120 ||
      typeof body.annee_scolaire !== "string" || !/^\d{4}-\d{4}$/.test(body.annee_scolaire) ||
      typeof body.montant_gnf !== "number" || !Number.isSafeInteger(body.montant_gnf) ||
      body.montant_gnf <= 0 || body.montant_gnf > MAX_GNF_AMOUNT ||
      (body.echeance !== undefined && body.echeance !== null &&
        (typeof body.echeance !== "string" || !isIsoDate(body.echeance)))) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const { data: classroom, error: classError } = await access.supabase.from("classes")
    .select("id")
    .eq("id", body.classe_id)
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .maybeSingle();
  if (classError || !classroom) return NextResponse.json({ error: "classe_invalide" }, { status: 400 });

  const { data, error } = await access.supabase.from("fees").insert({
    school_id: access.school.id,
    classe_id: body.classe_id,
    libelle: body.libelle.trim(),
    annee_scolaire: body.annee_scolaire,
    montant_gnf: body.montant_gnf,
    echeance: body.echeance ?? null,
  }).select("id,classe_id,libelle,annee_scolaire,montant_gnf,echeance,created_at").single();

  if (error) return NextResponse.json({ error: "creation_frais_impossible" }, { status: 500 });
  const response = NextResponse.json({ fee: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
