import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Context = { params: Promise<{ slug: string; id: string }> };

/** GET — short-lived signed URL for a document belonging to this school. */
export async function GET(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  // Admissions staff verify the pieces; Scolarité reads the pieces of the
  // accepted candidates it takes over (#319). The `application_documents` RLS
  // policy restricts a registrar to the accepted/converted applications only.
  if (!roleCanAccess(access.role, "admissions_read")
    && !roleCanAccess(access.role, "academic_read")) {
    return NextResponse.json({ error: "permission_admissions_requise" }, { status: 403 });
  }
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "admissions");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:admissions:document:download" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { data: document, error } = await access.supabase.from("application_documents")
    .select("id, storage_path, file_name, applications!inner(school_id)")
    .eq("id", id)
    .eq("applications.school_id", access.school.id)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!document?.storage_path) return NextResponse.json({ error: "document_introuvable" }, { status: 404 });

  const { data: signed, error: signedError } = await access.supabase.storage
    .from("admission-documents")
    .createSignedUrl(document.storage_path, 60, { download: document.file_name });
  if (signedError || !signed?.signedUrl) {
    return NextResponse.json({ error: "telechargement_indisponible" }, { status: 503 });
  }

  const response = NextResponse.json({ url: signed.signedUrl, expires_in: 60 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
