import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import QRCode from "qrcode";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  buildOfficialDocumentPdf,
  isGeneratableDocumentType,
  officialDocumentContentHash,
  OFFICIAL_DOCUMENT_TEMPLATE_VERSION,
  verificationPayload,
  type OfficialDocumentSnapshot,
} from "@/lib/official-document";

/**
 * Documents officiels (#386).
 * POST : émet une attestation de scolarité (seul type générable sans
 *        décision métier supplémentaire ; relevé/PV bloqués OPEN-002).
 *        Direction/admin du tenant. Réponse : référence, URL et QR de
 *        vérification (identifiant opaque), PDF en base64.
 * GET  : registre du tenant (direction/admin/scolarité).
 */

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function authorize(request: NextRequest, context: Context, roles: string[]) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return { ok: false as const, response: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  }
  if (!roles.includes(auth.access.role)) {
    return { ok: false as const, response: NextResponse.json({ error: "permission_documents_requise" }, { status: 403 }) };
  }
  return { ok: true as const, access: auth.access };
}

export async function GET(request: NextRequest, context: Context) {
  const auth = await authorize(request, context, ["director", "admin", "registrar"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const { data, error } = await access.supabase
    .from("official_documents")
    .select("id,student_id,document_type,reference,status,issued_by,issued_at,revoked_at")
    .eq("school_id", access.school.id)
    .order("issued_at", { ascending: false });
  if (error) return NextResponse.json({ error: "documents_indisponibles" }, { status: 500 });

  const response = NextResponse.json({ official_documents: data ?? [] });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const auth = await authorize(request, context, ["director", "admin"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rateLimit = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:official-documents:issue",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as { student_id?: unknown; document_type?: unknown };
  if (typeof body.student_id !== "string" || !UUID.test(body.student_id)) {
    return NextResponse.json({ error: "eleve_invalide" }, { status: 400 });
  }
  const documentType =
    typeof body.document_type === "string" ? body.document_type : "attestation_scolarite";
  if (!isGeneratableDocumentType(documentType)) {
    return NextResponse.json(
      { error: "type_document_decision_metier_requise" },
      { status: 409 }
    );
  }

  const { data: student, error: studentError } = await access.supabase
    .from("students")
    .select("id,nom,classe_id,matricule,classes(nom)")
    .eq("id", body.student_id)
    .eq("school_id", access.school.id)
    .is("archived_at", null)
    .maybeSingle();
  if (studentError) return NextResponse.json({ error: "verification_impossible" }, { status: 500 });
  if (!student) return NextResponse.json({ error: "eleve_invalide" }, { status: 400 });

  const classe = Array.isArray(student.classes) ? student.classes[0] : student.classes;
  const issuedAt = new Date().toISOString();
  const snapshot: OfficialDocumentSnapshot = {
    schoolName: access.school.name,
    studentName: student.nom as string,
    matricule: (student.matricule as string | null) ?? null,
    classeName: (classe as { nom?: string } | null)?.nom ?? null,
    academicYearLabel: null,
    issuedAt,
    templateVersion: OFFICIAL_DOCUMENT_TEMPLATE_VERSION,
  };
  const reference = `DOC-${issuedAt.slice(0, 10).replace(/-/g, "")}-${randomUUID().slice(0, 8).toUpperCase()}`;
  const token = randomBytes(24).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const pdf = buildOfficialDocumentPdf({
    reference,
    type: "attestation_scolarite",
    snapshot,
  });
  const contentHash = officialDocumentContentHash(pdf);

  const { data, error } = await access.supabase
    .from("official_documents")
    .insert({
      school_id: access.school.id,
      student_id: body.student_id,
      document_type: "attestation_scolarite",
      reference,
      verification_token_hash: tokenHash,
      content_hash: contentHash,
      snapshot,
      status: "valid",
      issued_by: access.userId,
      issued_at: issuedAt,
    })
    .select("id,reference,document_type,status,issued_at")
    .single();
  if (error || !data) {
    return NextResponse.json({ error: "emission_document_impossible" }, { status: 500 });
  }

  const verifyUrl = new URL("/api/documents/verify", request.nextUrl.origin).toString();
  const qrDataUrl = await QRCode.toDataURL(verificationPayload(verifyUrl, token), {
    errorCorrectionLevel: "M",
    margin: 1,
    width: 256,
  });

  const response = NextResponse.json(
    {
      document: data,
      verification_url: verificationPayload(verifyUrl, token),
      qr_data_url: qrDataUrl,
      pdf_base64: Buffer.from(pdf).toString("base64"),
    },
    { status: 201 }
  );
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
