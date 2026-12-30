import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { REFRESH_COOKIE, requestAccessToken, requireAdmin } from "@/lib/auth";
import {
  clampSignedUrlExpirySeconds,
  parsePrivateStudentPhotoPath,
} from "@/lib/student-photo-url";

/**
 * POST /api/student-photos/signed-url
 * Generate a signed URL for a private student photo.
 * Only accessible by school staff (director, admin, registrar) for their own school.
 */
export async function POST(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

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
    const { photoPath, expiresInSeconds } = body as { photoPath: string; expiresInSeconds?: number };

    // Format strict student-photos/<school_id>/<fichier> (#162) : le
    // bucket legacy public et toute traversée sont refusés.
    const parsed = parsePrivateStudentPhotoPath(
      typeof photoPath === "string" ? photoPath : null
    );
    if (!parsed) {
      return NextResponse.json({ error: "Format de chemin invalide" }, { status: 400 });
    }
    if (parsed.schoolId !== schoolId.toLowerCase()) {
      return NextResponse.json({ error: "Acces interdit a cet etablissement" }, { status: 403 });
    }

    // createSignedUrl attend le chemin d'objet DANS le bucket, sans le
    // préfixe student-photos/ ; durée bornée côté serveur (60 s à 1 h).
    const supabaseAdmin = createSupabaseAdmin();
    const { data, error } = await supabaseAdmin.storage
      .from("student-photos")
      .createSignedUrl(parsed.objectPath, clampSignedUrlExpirySeconds(expiresInSeconds));

    if (error || !data?.signedUrl) {
      return NextResponse.json({ error: "Impossible de generer l'URL signee" }, { status: 500 });
    }

    return NextResponse.json({ signedUrl: data.signedUrl });
  } catch {
    return NextResponse.json({ error: "Requete invalide" }, { status: 400 });
  }
}