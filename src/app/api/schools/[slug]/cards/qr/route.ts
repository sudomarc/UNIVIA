import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import QRCode from "qrcode";

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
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

  const code = request.nextUrl.searchParams.get("code")?.trim();
  if (!code || code.length > 64) {
    return NextResponse.json({ error: "code_invalide" }, { status: 400 });
  }

  const { data: student, error: studentError } = await access.supabase.from("students")
    .select("id")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .eq("code_qr", code)
    .is("archived_at", null)
    .maybeSingle();

  if (studentError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!student) return NextResponse.json({ error: "eleve_introuvable" }, { status: 404 });

  try {
    const buffer = await QRCode.toBuffer(code, {
      margin: 1,
      width: 220,
      errorCorrectionLevel: "M",
    });
    const response = new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "private, max-age=86400",
      },
    });
    if (access.session) setSessionCookies(response, access.session);
    return response;
  } catch {
    return NextResponse.json({ error: "qr_generation" }, { status: 500 });
  }
}
