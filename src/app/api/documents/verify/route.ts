import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  publicVerificationView,
  type OfficialDocumentStatus,
  type OfficialDocumentType,
} from "@/lib/official-document";

/**
 * GET /api/documents/verify?t=<jeton opaque> (#386)
 * Vérification publique limitée en débit : statut minimal uniquement
 * (valide/révoqué, établissement, type, référence, date d'émission).
 * Jamais le contenu, les notes ou les données personnelles du document.
 * Le jeton n'est comparé que par son empreinte SHA-256.
 */

export async function GET(request: NextRequest) {
  const rateLimit = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "public:documents:verify",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const token = request.nextUrl.searchParams.get("t") ?? "";
  if (token.length < 16 || token.length > 128) {
    return NextResponse.json({ error: "reference_inconnue" }, { status: 404 });
  }
  const tokenHash = createHash("sha256").update(token).digest("hex");

  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch {
    return NextResponse.json({ error: "verification_indisponible" }, { status: 503 });
  }

  const { data, error } = await admin
    .from("official_documents")
    .select("status,document_type,reference,issued_at,schools(name)")
    .eq("verification_token_hash", tokenHash)
    .maybeSingle();
  if (error) {
    return NextResponse.json({ error: "verification_indisponible" }, { status: 503 });
  }
  if (!data) {
    return NextResponse.json({ error: "reference_inconnue" }, { status: 404 });
  }

  const school = Array.isArray(data.schools) ? data.schools[0] : data.schools;
  return NextResponse.json(
    publicVerificationView({
      status: data.status as OfficialDocumentStatus,
      schoolName: (school as { name?: string } | null)?.name ?? "",
      type: data.document_type as OfficialDocumentType,
      reference: data.reference as string,
      issuedAt: data.issued_at as string,
    }),
    { headers: { "cache-control": "no-store" } }
  );
}
