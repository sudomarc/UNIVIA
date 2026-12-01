import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * GET /api/admissions/programs
 * Catalogue public des programmes ouverts aux candidatures.
 * Accessible sans authentification (anon).
 * Filtres : school_id (slug), academic_year_id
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

  let query = supabase.from("admission_programs")
    .select(`
      id,
      academic_year_id,
      is_published,
      application_opens_at,
      application_closes_at,
      max_applications,
      application_fee_gnf,
      required_documents,
      prerequisites,
      contact_email,
      contact_phone,
      school_id,
      program_id,
      academic_year_id,
      schools!inner(id, name, slug, status),
      programs!inner(id, name, code, degree_type, total_credits),
      academic_years!inner(id, label, start_date, end_date)
    `)
    .eq("is_published", true)
    .eq("schools.status", "active");

  if (schoolSlug) {
    query = query.eq("schools.slug", schoolSlug);
  }
  if (academicYearId && UUID.test(academicYearId)) {
    query = query.eq("academic_year_id", academicYearId);
  }

  // Filtrer par dates d'ouverture/fermeture
  const now = new Date().toISOString();
  query = query.or(`application_opens_at.is.null,application_opens_at.lte.${now}`)
    .or(`application_closes_at.is.null,application_closes_at.gte.${now}`);

  query = query.order("schools.name", { ascending: true })
    .order("programs.name", { ascending: true });

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  interface AdmissionProgramWithRelations {
  id: string;
  is_published: boolean;
  application_opens_at: string | null;
  application_closes_at: string | null;
  max_applications: number | null;
  application_fee_gnf: number;
  required_documents: unknown;
  prerequisites: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  school_id: string;
  program_id: string;
  academic_year_id: string;
  schools: { id: string; name: string; slug: string; status: string }[];
  programs: { id: string; name: string; code: string; degree_type: string; total_credits: number }[];
  academic_years: { id: string; label: string; start_date: string; end_date: string }[];
}

  // Transformer pour le format public
  const programs = (data ?? []).map((item: AdmissionProgramWithRelations) => ({
    id: item.id,
    school: { id: item.schools?.[0]?.id, name: item.schools?.[0]?.name, slug: item.schools?.[0]?.slug },
    program: { id: item.programs?.[0]?.id, name: item.programs?.[0]?.name, code: item.programs?.[0]?.code, degree_type: item.programs?.[0]?.degree_type },
    academic_year: { id: item.academic_years?.[0]?.id, label: item.academic_years?.[0]?.label },
    application_opens_at: item.application_opens_at,
    application_closes_at: item.application_closes_at,
    max_applications: item.max_applications,
    application_fee_gnf: item.application_fee_gnf,
    required_documents: item.required_documents,
    prerequisites: item.prerequisites,
    contact_email: item.contact_email,
    contact_phone: item.contact_phone,
  }));

  return NextResponse.json({ programs });
}