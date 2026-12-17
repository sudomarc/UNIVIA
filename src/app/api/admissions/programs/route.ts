import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { isPubliclyListed, toPublicCatalogueEntry } from "@/lib/public-catalogue";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const RELATIONS = `
  schools!inner(id, name, slug, status),
  programs!inner(id, name, code, degree_type),
  academic_years!inner(id, label)
`;

const BASE_COLUMNS = `
  id,
  is_published,
  application_opens_at,
  application_closes_at,
  application_fee_gnf,
  required_documents,
  prerequisites,
  contact_email,
  contact_phone,
  ${RELATIONS}
`;

// Colonnes de la migration 20261227000009 (#174). Tant qu'elle n'est
// pas appliquée en Production, le catalogue retombe proprement sur la
// sélection historique au lieu de tomber en erreur.
const PUBLICATION_COLUMNS = `
  id,
  is_published,
  archived_at,
  publication_version,
  application_opens_at,
  application_closes_at,
  application_fee_gnf,
  required_documents,
  prerequisites,
  contact_email,
  contact_phone,
  ${RELATIONS}
`;

interface AdmissionProgramRow {
  id: string;
  is_published: boolean;
  archived_at?: string | null;
  publication_version?: number | null;
  application_opens_at: string | null;
  application_closes_at: string | null;
  application_fee_gnf: number | null;
  required_documents: unknown;
  prerequisites: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  schools: { id: string; name: string; slug: string; status: string } | { id: string; name: string; slug: string; status: string }[];
  programs: { id: string; name: string; code: string; degree_type: string | null } | { id: string; name: string; code: string; degree_type: string | null }[];
  academic_years: { id: string; label: string } | { id: string; label: string }[];
}

function first<T>(value: T | T[]): T {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * GET /api/admissions/programs
 * Catalogue public des programmes ouverts aux candidatures (#174).
 * Accessible sans authentification. Seuls les programmes publiés et
 * ouverts (période contrôlée par l'horloge serveur) sont listés, via
 * une projection liste blanche liée à la version publiée.
 * Filtres : school (slug), academic_year_id
 */
export async function GET(request: NextRequest) {
  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "public:admissions:programs" });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "trop_de_requetes", retryAfter: Math.ceil((rl.resetAt - Date.now()) / 1000) },
      { status: 429, headers: { "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)) } }
    );
  }

  const params = request.nextUrl.searchParams;
  const schoolSlug = params.get("school");
  const academicYearId = params.get("academic_year_id");
  const supabase = createServerSupabase();
  const now = new Date();

  async function fetchPrograms(columns: string) {
    let query = supabase
      .from("admission_programs")
      .select(columns)
      .eq("is_published", true)
      .eq("schools.status", "active");
    if (schoolSlug) query = query.eq("schools.slug", schoolSlug);
    if (academicYearId && UUID.test(academicYearId)) {
      query = query.eq("academic_year_id", academicYearId);
    }
    return query
      .order("schools.name", { ascending: true })
      .order("programs.name", { ascending: true });
  }

  let { data, error } = await fetchPrograms(PUBLICATION_COLUMNS);
  if (error && (error.code === "42703" || error.code === "PGRST204")) {
    ({ data, error } = await fetchPrograms(BASE_COLUMNS));
  }
  if (error) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  const rows = (data ?? []) as unknown as AdmissionProgramRow[];
  const programs = rows
    .filter((row) => isPubliclyListed(row, now))
    .map((row) =>
      toPublicCatalogueEntry(
        {
          ...row,
          school: first(row.schools),
          program: first(row.programs),
          academic_year: first(row.academic_years),
        },
        now
      )
    );

  return NextResponse.json({ programs });
}
