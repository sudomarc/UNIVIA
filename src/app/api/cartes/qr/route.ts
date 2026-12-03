import { NextResponse, type NextRequest } from "next/server";
import {
  REFRESH_COOKIE,
  requestAccessToken,
  requireAdmin,
  createServerSupabase,
  setSessionCookies,
} from "@/lib/auth";
import QRCode from "qrcode";

/**
 * GET /api/cartes/qr?code=… — rendu PNG du QR d'une carte élève (usage serveur
 * de la lib `qrcode`, jamais dans le bundle client). Auth admin requise :
 * le code d'une carte est une donnée élève minimisée mais non publique.
 */
export async function GET(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  // Require explicit tenant context: schoolId must come from the authenticated user's membership.
  const schoolId = auth.user.schoolId;
  if (!schoolId) {
    return NextResponse.json({ error: "contexte_etablissement_requis" }, { status: 400 });
  }

  const code = request.nextUrl.searchParams.get("code")?.trim();
  if (!code || code.length > 64) {
    return NextResponse.json({ error: "code_invalide" }, { status: 400 });
  }

  // Only render a QR for a non-archived student of the authenticated tenant:
  // a code is a minimized student datum, never a public renderable value.
  const supabase = createServerSupabase(auth.session?.access_token ?? accessToken);
  const { data: student, error: studentError } = await supabase.from("students")
    .select("id")
    .eq("school_id", schoolId)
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
        // Le QR d'un code est déterministe : on le cache côté navigateur pour
        // éviter de re-générer/télécharger une planche entière à chaque
        // impression (connectivité faible). `private` : lié à la session admin.
        "Cache-Control": "private, max-age=86400",
      },
    });
    if (auth.session) setSessionCookies(response, auth.session);
    return response;
  } catch {
    return NextResponse.json({ error: "qr_generation" }, { status: 500 });
  }
}
