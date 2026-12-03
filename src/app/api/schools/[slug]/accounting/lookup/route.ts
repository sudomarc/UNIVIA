import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ slug: string }> };
const SEARCH = /^[\p{L}\p{M}0-9 .'-]+$/u;

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "student_finance_read")) {
    return NextResponse.json({ error: "permission_finance_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:accounting:lookup" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2 || !SEARCH.test(q)) {
    return NextResponse.json({ error: "recherche_invalide" }, { status: 400 });
  }

  try {
    const admin = createSupabaseAdmin();
    const { data: students, error: studentsError } = await admin.from("students")
      .select("id,nom,prenom,code_qr,classe_id")
      .eq("school_id", access.school.id)
      .eq("is_demo", access.school.is_demo)
      .is("archived_at", null)
      .or(`nom.ilike.%${q}%,prenom.ilike.%${q}%,code_qr.ilike.%${q}%`)
      .order("nom")
      .limit(25);
    if (studentsError) return NextResponse.json({ error: "recherche_indisponible" }, { status: 500 });

    const classIds = [...new Set((students ?? []).map((student) => student.classe_id))];
    const [{ data: classes, error: classesError }, { data: fees, error: feesError }] = await Promise.all([
      classIds.length
        ? admin.from("classes").select("id,nom").eq("school_id", access.school.id).in("id", classIds)
        : Promise.resolve({ data: [], error: null }),
      classIds.length
        ? admin.from("fees").select("id,classe_id,libelle,annee_scolaire,montant_gnf,echeance")
            .eq("school_id", access.school.id).in("classe_id", classIds).order("libelle")
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (classesError || feesError) return NextResponse.json({ error: "recherche_indisponible" }, { status: 500 });

    const classNames = new Map((classes ?? []).map((item) => [item.id, item.nom]));
    const feesByClass = new Map<string, typeof fees>();
    for (const fee of fees ?? []) {
      const existing = feesByClass.get(fee.classe_id) ?? [];
      existing.push(fee);
      feesByClass.set(fee.classe_id, existing);
    }

    const response = NextResponse.json({
      results: (students ?? []).map((student) => ({
        id: student.id,
        name: [student.prenom, student.nom].filter(Boolean).join(" "),
        code_qr: student.code_qr,
        classe: classNames.get(student.classe_id) ?? "",
        fees: feesByClass.get(student.classe_id) ?? [],
      })),
    });
    if (access.session) setSessionCookies(response, access.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}
