import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "etudiant_invalide" }, { status: 400 });

  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) {
    return NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 5,
    windowMs: 60_000,
    keyPrefix: "tenant:students:qr-rotate",
  });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const codeQr = "UV-" + crypto.randomUUID().replaceAll("-", "").toUpperCase();
  const { data, error } = await access.supabase.from("students")
    .update({ code_qr: codeQr })
    .eq("id", id)
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .select("id,matricule,code_qr")
    .maybeSingle();

  if (error) return NextResponse.json({ error: "rotation_qr_impossible" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "etudiant_introuvable" }, { status: 404 });

  const response = NextResponse.json({
    ok: true,
    student: data,
    previous_qr_revoked: true,
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
