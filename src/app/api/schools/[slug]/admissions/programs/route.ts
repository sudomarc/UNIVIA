import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";
import {
  canAdministerCatalogue,
  catalogueState,
  parseCatalogueAdminConfig,
  sanitizeRequiredDocuments,
} from "@/lib/public-catalogue";

/**
 * Administration du catalogue public des formations (#174).
 *
 * GET  : entrées du tenant (tous états) + options formation/année pour
 *        créer une entrée. Direction/admin/admissions uniquement.
 * POST : crée une entrée NON publiée ; la publication est une action
 *        séparée (PATCH .../programs/[id]) qui incrémente la version
 *        visible par les candidats via trigger DB.
 *
 * La projection publique (/api/admissions/programs) reste une liste
 * blanche : les champs internes ci-dessous (capacité, état de gestion)
 * ne sortent jamais par la surface candidate.
 * Repli 503 tant que les migrations catalogue ne sont pas appliquées.
 */

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const COLUMNS = `
  id, program_id, academic_year_id, is_published, archived_at,
  publication_version, published_at, application_opens_at,
  application_closes_at, max_applications, application_fee_gnf,
  required_documents, prerequisites, contact_email, contact_phone,
  created_at, updated_at,
  programs!inner(id, name, code, degree_type),
  academic_years!inner(id, label)
`;

type CatalogueRow = {
  id: string;
  program_id: string;
  academic_year_id: string;
  is_published: boolean;
  archived_at: string | null;
  publication_version: number;
  published_at: string | null;
  application_opens_at: string | null;
  application_closes_at: string | null;
  max_applications: number | null;
  application_fee_gnf: number | null;
  required_documents: unknown;
  prerequisites: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  created_at: string;
  updated_at: string;
  programs: { id: string; name: string; code: string; degree_type: string | null } | { id: string; name: string; code: string; degree_type: string | null }[];
  academic_years: { id: string; label: string } | { id: string; label: string }[];
};

function first<T>(value: T | T[]): T {
  return Array.isArray(value) ? value[0] : value;
}

function toAdminEntry(row: CatalogueRow, now: Date) {
  return {
    id: row.id,
    program_id: row.program_id,
    academic_year_id: row.academic_year_id,
    program: first(row.programs),
    academic_year: first(row.academic_years),
    etat: catalogueState(row, now),
    is_published: row.is_published,
    archived_at: row.archived_at,
    publication_version: row.publication_version,
    published_at: row.published_at,
    application_opens_at: row.application_opens_at,
    application_closes_at: row.application_closes_at,
    max_applications: row.max_applications,
    application_fee_gnf: row.application_fee_gnf ?? 0,
    required_documents: sanitizeRequiredDocuments(row.required_documents),
    prerequisites: row.prerequisites,
    contact_email: row.contact_email,
    contact_phone: row.contact_phone,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function isNotDeployed(code: string | undefined): boolean {
  return code === "42703" || code === "PGRST204" || code === "42501";
}

async function authorize(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return { ok: false as const, response: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  }
  if (!canAdministerCatalogue(auth.access.role)) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: "permission_catalogue_requise" }, { status: 403 }),
    };
  }
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(auth.access, "admissions");
  if (!entitlementCheck.ok) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: entitlementCheck.error },
        { status: entitlementCheck.status }
      ),
    };
  }
  return { ok: true as const, access: auth.access };
}

export async function GET(request: NextRequest, context: Context) {
  const auth = await authorize(request, context);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rateLimit = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "tenant:admissions:catalogue-admin",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const { data, error } = await access.supabase
    .from("admission_programs")
    .select(COLUMNS)
    .eq("school_id", access.school.id)
    .order("created_at", { ascending: false });
  if (error) {
    const missing = isNotDeployed(error.code);
    return NextResponse.json(
      { error: missing ? "fonctionnalite_non_deployee" : "catalogue_indisponible" },
      { status: missing ? 503 : 500 }
    );
  }

  // Options de création : référentiels du tenant, lus côté serveur après
  // autorisation (le rôle admissions n'a pas academic_read).
  let programOptions: unknown[] = [];
  let yearOptions: unknown[] = [];
  try {
    const admin = createSupabaseAdmin();
    const [programs, years] = await Promise.all([
      admin
        .from("programs")
        .select("id,name,code,degree_type,is_active")
        .eq("school_id", access.school.id)
        .eq("is_active", true)
        .order("name"),
      admin
        .from("academic_years")
        .select("id,label,is_current")
        .eq("school_id", access.school.id)
        .order("label", { ascending: false }),
    ]);
    if (!programs.error) programOptions = programs.data ?? [];
    if (!years.error) yearOptions = years.data ?? [];
  } catch {
    programOptions = [];
    yearOptions = [];
  }

  const now = new Date();
  const rows = (data ?? []) as unknown as CatalogueRow[];
  const response = NextResponse.json({
    catalogue: rows.map((row) => toAdminEntry(row, now)),
    program_options: programOptions,
    academic_year_options: yearOptions,
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const auth = await authorize(request, context);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rateLimit = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:admissions:catalogue-admin:create",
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
  const body = payload as Record<string, unknown>;
  if (
    typeof body.program_id !== "string" || !UUID.test(body.program_id) ||
    typeof body.academic_year_id !== "string" || !UUID.test(body.academic_year_id)
  ) {
    return NextResponse.json({ error: "champs_catalogue_invalides" }, { status: 400 });
  }
  const parsed = parseCatalogueAdminConfig(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const [{ data: program, error: programError }, { data: year, error: yearError }] =
    await Promise.all([
      access.supabase
        .from("programs")
        .select("id")
        .eq("id", body.program_id)
        .eq("school_id", access.school.id)
        .maybeSingle(),
      access.supabase
        .from("academic_years")
        .select("id")
        .eq("id", body.academic_year_id)
        .eq("school_id", access.school.id)
        .maybeSingle(),
    ]);
  if (programError || yearError) {
    return NextResponse.json({ error: "catalogue_indisponible" }, { status: 500 });
  }
  if (!program || !year) {
    return NextResponse.json({ error: "formation_ou_annee_invalide" }, { status: 400 });
  }

  const { data, error } = await access.supabase
    .from("admission_programs")
    .insert({
      school_id: access.school.id,
      program_id: body.program_id,
      academic_year_id: body.academic_year_id,
      is_published: false,
      ...parsed.config,
    })
    .select(COLUMNS)
    .single();
  if (error) {
    if (isNotDeployed(error.code)) {
      return NextResponse.json({ error: "fonctionnalite_non_deployee" }, { status: 503 });
    }
    const status = error.code === "23505" ? 409 : 500;
    return NextResponse.json(
      {
        error:
          status === 409
            ? "programme_catalogue_deja_existant"
            : "publication_catalogue_impossible",
      },
      { status }
    );
  }

  const response = NextResponse.json(
    { catalogue_entry: toAdminEntry(data as unknown as CatalogueRow, new Date()) },
    { status: 201 }
  );
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
