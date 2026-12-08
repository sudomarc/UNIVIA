import { NextResponse, type NextRequest } from "next/server";
import { requireLegacyModuleAccess } from "@/lib/legacy-entitlements";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { REFRESH_COOKIE, requestAccessToken, requireAdmin } from "@/lib/auth";

/**
 * POST /api/student-photos/signed-url
 * Generate a signed URL for a private student photo.
 * Only accessible by school staff (director, admin, registrar) for their own school.
 */
export async function POST(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const entitlementResponse = await requireLegacyModuleAccess(request, auth, accessToken, "academic");
  if (entitlementResponse) return entitlementResponse;

  // Verify school context
  const schoolId = auth.user.schoolId;
  if (!schoolId) {
    return NextResponse.json({ error: "contexte_etablissement_requis" }, { status: 400 });
  }

  // Verify role has permission to view student photos
  const allowedRoles = ["director", "admin", "registrar"];
  if (!auth.user.role || !allowedRoles.includes(auth.user.role)) {
    return NextResponse.json({ error: "acces_refuse" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { photoPath, expiresInSeconds = 3600 } = body as { photoPath: string; expiresInSeconds?: number };

    if (!photoPath || typeof photoPath !== "string") {
      return NextResponse.json({ error: "photoPath requis" }, { status: 400 });
    }

    // Validate the path format: student-photos/<school_id>/filename
    if (!photoPath.startsWith("student-photos/")) {
      return NextResponse.json({ error: "Format de chemin invalide" }, { status: 400 });
    }

    const pathParts = photoPath.split("/");
    if (pathParts.length !== 3) {
      return NextResponse.json({ error: "Format de chemin invalide" }, { status: 400 });
    }

    const pathSchoolId = pathParts[1];
    if (pathSchoolId !== schoolId) {
      return NextResponse.json({ error: "Acces interdit a cet etablissement" }, { status: 403 });
    }

    // Generate signed URL using admin client
    const supabaseAdmin = createSupabaseAdmin();
    const { data, error } = await supabaseAdmin.storage
      .from("student-photos")
      .createSignedUrl(photoPath, expiresInSeconds);

    if (error || !data?.signedUrl) {
      return NextResponse.json({ error: "Impossible de generer l'URL signee" }, { status: 500 });
    }

    return NextResponse.json({ signedUrl: data.signedUrl });
  } catch {
    return NextResponse.json({ error: "Requete invalide" }, { status: 400 });
  }
}