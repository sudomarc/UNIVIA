import { NextResponse, type NextRequest } from "next/server";
import {
  REFRESH_COOKIE,
  requestAccessToken,
} from "@/lib/auth";
import QRCode from "qrcode";
import { requireModuleAccess, type EntitlementError } from "@/lib/entitlements";

/**
 * GET /api/cartes/qr?code=… — rendu PNG du QR d'une carte élève (usage serveur
 * de la lib `qrcode`, jamais dans le bundle client). Auth admin requise :
 * le code d'une carte est une donnée élève minimisée mais non publique.
 */

function handleEntitlementError(error: EntitlementError): NextResponse {
  return NextResponse.json(
    { error: error.message, details: error.details },
    { status: error.status }
  );
}

async function getQrEntitlements(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  if (!accessToken) {
    const { EntitlementError } = await import("@/lib/entitlements");
    throw new EntitlementError("session_requise", 401, {});
  }
  try {
    return await requireModuleAccess(accessToken, {
      requiredModule: "academic",
      requiredCapability: "academic_read",
    });
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) throw e;
    const { EntitlementError } = await import("@/lib/entitlements");
    throw new EntitlementError("verification_entitlements_echouee", 500, {});
  }
}

export async function GET(request: NextRequest) {
  try {
    await getQrEntitlements(request);
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) return handleEntitlementError(e);
    throw e;
  }

  const accessToken = requestAccessToken(request)!;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  const code = request.nextUrl.searchParams.get("code")?.trim();
  if (!code || code.length > 64) {
    return NextResponse.json({ error: "code_invalide" }, { status: 400 });
  }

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
    const authModule = await import("@/lib/auth");
    const authCheck = await authModule.requireAdmin(accessToken, refreshToken);
    if (authCheck.ok && authCheck.session) authModule.setSessionCookies(response, authCheck.session);
    return response;
  } catch {
    return NextResponse.json({ error: "qr_generation" }, { status: 500 });
  }
}