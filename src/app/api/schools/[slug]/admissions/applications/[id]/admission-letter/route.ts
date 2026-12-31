import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { buildAdmissionLetterPdf, isAdmissionLetterEligible } from "@/lib/admission-letter";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

/**
 * GET .../admissions/applications/[id]/admission-letter (#320)
 * Attestation d'admission PDF, uniquement après décision officielle
 * d'acceptation (ou conversion). Staff admissions/direction/admin.
 */

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function first<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export async function GET(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!["director", "admin", "admissions", "registrar"].includes(access.role)) {
    return NextResponse.json({ error: "permission_admissions_requise" }, { status: 403 });
  }
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "admissions");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rateLimit = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:admissions:admission-letter",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const { data, error } = await access.supabase
    .from("applications")
    .select(
      "id,reference,status,decided_at,converted_student_id,candidates!inner(full_name),admission_programs!inner(programs!inner(name),academic_years!inner(label))"
    )
    .eq("id", id)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "candidature_introuvable" }, { status: 404 });
  if (!isAdmissionLetterEligible(data.status as string)) {
    return NextResponse.json({ error: "attestation_apres_admission_uniquement" }, { status: 409 });
  }

  let matricule: string | null = null;
  if (data.converted_student_id) {
    const { data: student } = await access.supabase
      .from("students")
      .select("matricule")
      .eq("id", data.converted_student_id)
      .eq("school_id", access.school.id)
      .maybeSingle();
    matricule = (student?.matricule as string | null) ?? null;
  }

  const candidate = first(data.candidates as never) as { full_name: string } | null;
  const admissionProgram = first(data.admission_programs as never) as {
    programs: { name: string } | { name: string }[];
    academic_years: { label: string } | { label: string }[];
  } | null;
  const program = admissionProgram ? first(admissionProgram.programs) : null;
  const year = admissionProgram ? first(admissionProgram.academic_years) : null;

  const pdf = buildAdmissionLetterPdf({
    schoolName: access.school.name,
    candidateName: candidate?.full_name ?? "Candidat",
    programName: program?.name ?? "Formation",
    academicYearLabel: year?.label ?? null,
    decidedAt: (data.decided_at as string | null) ?? null,
    applicationReference: (data.reference as string) ?? id,
    matricule,
  });

  return new NextResponse(Buffer.from(pdf), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="attestation-admission-${id.slice(0, 8)}.pdf"`,
      "cache-control": "private, no-store",
    },
  });
}
