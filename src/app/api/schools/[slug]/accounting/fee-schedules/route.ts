import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { feeScheduleTotals, parseFeeScheduleItems } from "@/lib/fee-schedule";

/**
 * Barèmes de frais par formation et année académique (#312).
 *
 * GET  : grilles du tenant (direction/admin/comptabilité/scolarité).
 * POST : crée un brouillon versionné (direction/admin uniquement) avec ses
 *        lignes obligatoire/facultatif. La publication passe par
 *        POST .../fee-schedules/[id]/publish (atomique, immuable ensuite).
 * Les anciennes routes fees par classe restent compatibles.
 */

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const READ_ROLES = ["director", "admin", "accountant", "registrar"];
const WRITE_ROLES = ["director", "admin"];

async function authorize(request: NextRequest, context: Context, roles: string[]) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return { ok: false as const, response: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  }
  if (!roles.includes(auth.access.role)) {
    return { ok: false as const, response: NextResponse.json({ error: "permission_bareme_requise" }, { status: 403 }) };
  }
  return { ok: true as const, access: auth.access };
}

export async function GET(request: NextRequest, context: Context) {
  const auth = await authorize(request, context, READ_ROLES);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const { data, error } = await access.supabase
    .from("fee_schedules")
    .select(
      "id,program_id,academic_year_id,version,status,effective_from,effective_to,published_at,created_at,fee_schedule_items(id,libelle,category,montant_gnf,echeance)"
    )
    .eq("school_id", access.school.id)
    .order("created_at", { ascending: false });
  if (error) {
    const code = (error as { code?: string }).code;
    if (code === "42P01" || code === "PGRST205" || code === "42703") {
      return NextResponse.json(
        { error: "fonctionnalite_non_deployee" },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "baremes_indisponibles" }, { status: 500 });
  }

  const response = NextResponse.json({ fee_schedules: data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const auth = await authorize(request, context, WRITE_ROLES);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rateLimit = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:fee-schedules",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as {
    program_id?: unknown;
    academic_year_id?: unknown;
    items?: unknown;
  };
  if (
    typeof body.program_id !== "string" || !UUID.test(body.program_id) ||
    typeof body.academic_year_id !== "string" || !UUID.test(body.academic_year_id)
  ) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }
  const parsed = parseFeeScheduleItems(body.items);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const [{ data: program, error: programError }, { data: year, error: yearError }] =
    await Promise.all([
      access.supabase.from("programs").select("id")
        .eq("id", body.program_id).eq("school_id", access.school.id).maybeSingle(),
      access.supabase.from("academic_years").select("id")
        .eq("id", body.academic_year_id).eq("school_id", access.school.id).maybeSingle(),
    ]);
  if (programError || yearError) {
    return NextResponse.json({ error: "verification_impossible" }, { status: 500 });
  }
  if (!program || !year) {
    return NextResponse.json({ error: "formation_ou_annee_invalide" }, { status: 400 });
  }

  const { data: latest, error: latestError } = await access.supabase
    .from("fee_schedules")
    .select("version")
    .eq("school_id", access.school.id)
    .eq("program_id", body.program_id)
    .eq("academic_year_id", body.academic_year_id)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const { data: schedule, error: scheduleError } = await access.supabase
    .from("fee_schedules")
    .insert({
      school_id: access.school.id,
      program_id: body.program_id,
      academic_year_id: body.academic_year_id,
      version: (latest?.version ?? 0) + 1,
      status: "draft",
      created_by: access.userId,
    })
    .select("id,program_id,academic_year_id,version,status,created_at")
    .single();
  if (scheduleError || !schedule) {
    return NextResponse.json({ error: "creation_bareme_impossible" }, { status: 500 });
  }

  const { error: itemsError } = await access.supabase.from("fee_schedule_items").insert(
    parsed.items.map((item) => ({
      school_id: access.school.id,
      fee_schedule_id: schedule.id,
      libelle: item.libelle,
      category: item.category,
      montant_gnf: item.montant_gnf,
      echeance: item.echeance,
    }))
  );
  if (itemsError) {
    return NextResponse.json({ error: "creation_lignes_bareme_impossible" }, { status: 500 });
  }

  const response = NextResponse.json(
    { fee_schedule: schedule, items: parsed.items, totals: feeScheduleTotals(parsed.items) },
    { status: 201 }
  );
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
