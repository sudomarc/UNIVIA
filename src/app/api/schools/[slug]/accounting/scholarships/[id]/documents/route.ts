import { createHash, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  canReadScholarshipDocuments,
  canUploadScholarshipDocument,
  scholarshipDocumentStoragePath,
  validateScholarshipDocument,
} from "@/lib/scholarship";

/**
 * Justificatifs joints à une décision de bourse (#314).
 *
 * GET  : director/comptabilité, métadonnées du tenant (jamais le chemin
 *        de stockage brut dans la réponse de liste).
 * POST : director uniquement, multipart `file`. Taille, type déclaré et
 *        signature réelle vérifiés serveur ; stockage privé
 *        school-documents sous <school>/scholarships/<decision>/ ;
 *        métadonnées append-only avec empreinte SHA-256. Si l'insertion
 *        échoue, l'objet orphelin est nettoyé. Aucun fichier réel dans
 *        les tests.
 */

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function notDeployed(error: { code?: string } | null): boolean {
  const code = error?.code;
  return code === "42P01" || code === "PGRST205" || code === "42703";
}

async function authorize(
  request: NextRequest,
  context: Context,
  mode: "read" | "upload"
) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: "identifiant_invalide" },
        { status: 400 }
      ),
    };
  }
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: auth.error }, { status: auth.status }),
    };
  }
  const allowed =
    mode === "upload"
      ? canUploadScholarshipDocument(auth.access.role)
      : canReadScholarshipDocuments(auth.access.role);
  if (!allowed) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: "permission_direction_requise" },
        { status: 403 }
      ),
    };
  }
  return { ok: true as const, access: auth.access, scholarshipId: id };
}

export async function GET(request: NextRequest, context: Context) {
  const auth = await authorize(request, context, "read");
  if (!auth.ok) return auth.response;
  const { access, scholarshipId } = auth;

  const { data: scholarship, error: scholarshipError } = await access.supabase
    .from("scholarships")
    .select("id")
    .eq("id", scholarshipId)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (scholarshipError) {
    return NextResponse.json(
      {
        error: notDeployed(scholarshipError)
          ? "fonctionnalite_non_deployee"
          : "avantages_indisponibles",
      },
      { status: notDeployed(scholarshipError) ? 503 : 500 }
    );
  }
  if (!scholarship) {
    return NextResponse.json({ error: "avantage_introuvable" }, { status: 404 });
  }

  const { data, error } = await access.supabase
    .from("scholarship_documents")
    .select("id,file_name,mime_type,size_bytes,sha256,uploaded_by,created_at")
    .eq("school_id", access.school.id)
    .eq("scholarship_id", scholarshipId)
    .order("created_at", { ascending: true });
  if (error) {
    return NextResponse.json(
      {
        error: notDeployed(error)
          ? "fonctionnalite_non_deployee"
          : "justificatifs_indisponibles",
      },
      { status: notDeployed(error) ? 503 : 500 }
    );
  }

  const response = NextResponse.json({ documents: data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const auth = await authorize(request, context, "upload");
  if (!auth.ok) return auth.response;
  const { access, scholarshipId } = auth;

  const rateLimit = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:scholarship-documents",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const { data: scholarship, error: scholarshipError } = await access.supabase
    .from("scholarships")
    .select("id")
    .eq("id", scholarshipId)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (scholarshipError) {
    return NextResponse.json(
      {
        error: notDeployed(scholarshipError)
          ? "fonctionnalite_non_deployee"
          : "avantages_indisponibles",
      },
      { status: notDeployed(scholarshipError) ? 503 : 500 }
    );
  }
  if (!scholarship) {
    return NextResponse.json({ error: "avantage_introuvable" }, { status: 404 });
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("multipart/form-data")) {
    return NextResponse.json({ error: "justificatif_requis" }, { status: 400 });
  }
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "justificatif_requis" }, { status: 400 });
  }
  const file = formData.get("file");
  if (!file || typeof file === "string" || !("arrayBuffer" in file)) {
    return NextResponse.json({ error: "justificatif_requis" }, { status: 400 });
  }
  if (file.name.length > 255) {
    return NextResponse.json(
      { error: "justificatif_format_non_autorise" },
      { status: 400 }
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const validated = validateScholarshipDocument({
    bytes,
    declaredMimeType: file.type,
  });
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }

  const storagePath = scholarshipDocumentStoragePath({
    schoolId: access.school.id,
    scholarshipId,
    objectId: randomUUID(),
    extension: validated.extension,
  });
  const { error: uploadError } = await access.supabase.storage
    .from("school-documents")
    .upload(storagePath, bytes, {
      contentType: validated.mimeType,
      upsert: false,
    });
  if (uploadError) {
    return NextResponse.json(
      { error: "depot_justificatif_impossible" },
      { status: 503 }
    );
  }

  const { data: document, error: insertError } = await access.supabase
    .from("scholarship_documents")
    .insert({
      school_id: access.school.id,
      scholarship_id: scholarshipId,
      file_name: file.name,
      mime_type: validated.mimeType,
      size_bytes: validated.sizeBytes,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      storage_path: storagePath,
      uploaded_by: access.userId,
    })
    .select("id,file_name,mime_type,size_bytes,sha256,uploaded_by,created_at")
    .single();
  if (insertError || !document) {
    // Nettoyage de l'objet orphelin ; une pièce enregistrée reste, elle,
    // non supprimable (policy + trigger append-only).
    await access.supabase.storage.from("school-documents").remove([storagePath]);
    return NextResponse.json(
      {
        error: notDeployed(insertError)
          ? "fonctionnalite_non_deployee"
          : "depot_justificatif_impossible",
      },
      { status: notDeployed(insertError) ? 503 : 500 }
    );
  }

  const response = NextResponse.json({ document }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
