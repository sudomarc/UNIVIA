import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Context = { params: Promise<{ slug: string; id: string }> };

function canManageAdmission(actorRole: string): boolean {
  return ["dev", "director", "admin", "registrar"].includes(actorRole);
}

async function authorize(request: NextRequest, slug: string) {
  const access = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!access.ok) return { response: NextResponse.json({ error: access.error }, { status: access.status }) };
  if (!canManageAdmission(access.access.role)) {
    return { response: NextResponse.json({ error: "permission_admissions_requise" }, { status: 403 }) };
  }
  return { access: access.access };
}

interface ApplicationRaw {
  id: string;
  status: string;
  form_data: Record<string, unknown> | null;
  documents: unknown;
  admin_notes: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  decided_at: string | null;
  candidate_id: string;
  admission_program_id: string;
  candidates: { id: string; email: string; full_name: string; phone: string | null; date_of_birth: string | null; nationality: string | null }[];
  admission_programs: {
    id: string;
    program_id: string;
    academic_year_id: string;
    application_fee_gnf: number;
    programs: { id: string; name: string; code: string; degree_type: string }[];
    academic_years: { id: string; label: string }[];
  }[];
  application_documents: { id: string; document_type: string; file_name: string; file_size: number; mime_type: string; uploaded_at: string; verified: boolean }[];
  application_events: { id: string; event_type: string; actor_id: string | null; actor_role: string; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null; description: string | null; created_at: string }[];
  reference: string;
  created_at: string;
  updated_at: string;
}


export async function GET(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:admissions:application:read" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const supabase = guard.access.supabase;

  const result = await supabase.from("applications")
    .select(`
      id, reference, status, form_data, documents, admin_notes,
      submitted_at, reviewed_at, decided_at,
      candidate_id,
      admission_program_id,
      candidates!inner(id, email, full_name, phone, date_of_birth, nationality),
      admission_programs!inner(
        id, program_id, academic_year_id, application_fee_gnf,
        programs!inner(id, name, code, degree_type),
        academic_years!inner(id, label)
      ),
      application_documents(id, document_type, file_name, file_size, mime_type, uploaded_at, verified),
      application_events(id, event_type, actor_id, actor_role, old_data, new_data, description, created_at)
    `)
    .eq("id", id)
    .eq("school_id", guard.access.school.id)
    .maybeSingle();

  const { data: application, error } = result as { data: ApplicationRaw | null; error: unknown };

  let transformedApplication: ApplicationRaw | null = application;
  if (application) {
    const candidate = application.candidates?.[0] ?? null;
    const admissionProgram = application.admission_programs?.[0] ?? null;
    let transformedAdmissionProgram = null;
    if (admissionProgram) {
      transformedAdmissionProgram = {
        ...admissionProgram,
        programs: admissionProgram.programs?.[0] ?? null,
        academic_years: admissionProgram.academic_years?.[0] ?? null,
      };
    }
    transformedApplication = {
      ...application,
      candidates: candidate,
      admission_programs: transformedAdmissionProgram,
    } as unknown as ApplicationRaw;
  }

  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!transformedApplication) return NextResponse.json({ error: "candidature_introuvable" }, { status: 404 });

  const response = NextResponse.json({ application: transformedApplication });
  if (guard.access.session) setSessionCookies(response, guard.access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:admissions:application:update" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const status = typeof body.status === "string" ? body.status : undefined;
  const adminNotes = body.admin_notes === undefined || body.admin_notes === "" ? null : typeof body.admin_notes === "string" ? body.admin_notes.trim() : null;

  if (status === undefined && adminNotes === null) {
    return NextResponse.json({ error: "aucune_modification" }, { status: 400 });
  }

  const supabase = guard.access.supabase;

  const { data: application, error: appError } = await supabase.from("applications")
    .select("id, status")
    .eq("id", id)
    .eq("school_id", guard.access.school.id)
    .maybeSingle();

  if (appError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!application) return NextResponse.json({ error: "candidature_introuvable" }, { status: 404 });

  // Valider les transitions de statut
  const currentStatus = (application as Record<string, unknown>).status as string;
  const validTransitions: Record<string, string[]> = {
    draft: ["submitted", "withdrawn"],
    submitted: ["under_review", "additional_docs_requested", "withdrawn"],
    under_review: ["additional_docs_requested", "accepted", "rejected"],
    additional_docs_requested: ["submitted", "under_review", "accepted", "rejected", "withdrawn"],
    accepted: [],
    rejected: ["withdrawn"],
    withdrawn: [],
    cancelled: [],
  };

  if (status !== undefined) {
    if (!validTransitions[currentStatus]?.includes(status)) {
      return NextResponse.json({ error: "transition_invalide" }, { status: 400 });
    }

    const updates: Record<string, unknown> = { status };
    if (status === "accepted" || status === "rejected") {
      updates.decided_at = new Date().toISOString();
      updates.decided_by = guard.access.userId;
    } else if (status === "under_review") {
      updates.reviewed_at = new Date().toISOString();
      updates.reviewed_by = guard.access.userId;
    } else if (status === "additional_docs_requested") {
      updates.reviewed_at = new Date().toISOString();
      updates.reviewed_by = guard.access.userId;
    }

    const { data, error } = await supabase.from("applications")
      .update(updates)
      .eq("id", id)
      .select("id, status, updated_at")
      .maybeSingle();

    if (error) return NextResponse.json({ error: "mise_a_jour_impossible" }, { status: 500 });

    const response = NextResponse.json({ application: data });
    if (guard.access.session) setSessionCookies(response, guard.access.session);
    return response;
  }

  if (adminNotes !== null) {
    const { data, error } = await supabase.from("applications")
      .update({ admin_notes: adminNotes })
      .eq("id", id)
      .select("id, admin_notes, updated_at")
      .maybeSingle();

    if (error) return NextResponse.json({ error: "mise_a_jour_impossible" }, { status: 500 });

    const response = NextResponse.json({ application: data });
    if (guard.access.session) setSessionCookies(response, guard.access.session);
    return response;
  }

  return NextResponse.json({ error: "aucune_modification" }, { status: 400 });
}