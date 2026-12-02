import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";

type Context = { params: Promise<{ slug: string }> };
type ImportRow = {
  nom?: unknown;
  prenom?: unknown;
  classe_id?: unknown;
  email?: unknown;
  telephone?: unknown;
};

type NormalizedRow = {
  nom: string;
  prenom: string | null;
  classe_id: string;
  email: string | null;
  telephone: string | null;
  school_id: string;
  is_demo: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_ROWS = 500;

function validText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

/**
 * POST /api/schools/{slug}/students/import
 *
 * mode=preview validates rows against the authenticated tenant without writing.
 * A second request without mode=preview revalidates and inserts the batch in one
 * database statement. The tenant and demo flag always come from server context.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { access } = auth;
  const respond = (payload: unknown, status = 200) => {
    const response = NextResponse.json(payload, { status });
    if (access.session) setSessionCookies(response, access.session);
    return response;
  };
  if (!roleCanAccess(access.role, "academic_write")) {
    return NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "tenant:students:import",
  });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as { rows?: unknown; mode?: unknown };
  if (!Array.isArray(body.rows) || body.rows.length < 1 || body.rows.length > MAX_ROWS) {
    return NextResponse.json({ error: "limite_import_500" }, { status: 400 });
  }
  if (body.mode !== undefined && body.mode !== "preview") {
    return NextResponse.json({ error: "mode_invalide" }, { status: 400 });
  }

  const errors: Array<{ row: number; error: string }> = [];
  const normalized: NormalizedRow[] = [];
  const sourceRows = new Map<NormalizedRow, number>();

  (body.rows as ImportRow[]).forEach((row, index) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      errors.push({ row: index + 2, error: "ligne_invalide" });
      return;
    }

    const nom = validText(row.nom, 100) ? row.nom.trim() : "";
    const prenom = row.prenom === undefined || row.prenom === null || row.prenom === ""
      ? null
      : validText(row.prenom, 100) ? row.prenom.trim() : undefined;
    const classeId = typeof row.classe_id === "string" ? row.classe_id : "";
    const email = row.email === undefined || row.email === null || row.email === ""
      ? null
      : typeof row.email === "string" && isValidEmailAddress(row.email.trim())
        ? row.email.trim().toLowerCase()
        : undefined;
    const telephone = row.telephone === undefined || row.telephone === null || row.telephone === ""
      ? null
      : validText(row.telephone, 32) ? row.telephone.trim() : undefined;

    if (!nom) errors.push({ row: index + 2, error: "nom_invalide" });
    if (prenom === undefined) errors.push({ row: index + 2, error: "prenom_invalide" });
    if (!UUID.test(classeId)) errors.push({ row: index + 2, error: "classe_invalide" });
    if (email === undefined) errors.push({ row: index + 2, error: "email_invalide" });
    if (telephone === undefined) errors.push({ row: index + 2, error: "telephone_invalide" });
    if (nom && prenom !== undefined && UUID.test(classeId) &&
        email !== undefined && telephone !== undefined) {
      const normalizedRow: NormalizedRow = {
        nom,
        prenom,
        classe_id: classeId,
        email,
        telephone,
        school_id: access.school.id,
        is_demo: access.school.is_demo,
      };
      normalized.push(normalizedRow);
      sourceRows.set(normalizedRow, index + 2);
    }
  });

  const classIds = [...new Set(normalized.map((row) => row.classe_id))];
  const { data: classes, error: classesError } = classIds.length
    ? await access.supabase.from("classes").select("id")
        .eq("school_id", access.school.id)
        .eq("is_demo", access.school.is_demo)
        .is("archived_at", null)
        .in("id", classIds)
    : { data: [], error: null };

  if (classesError) {
    return NextResponse.json({ error: "verification_base_indisponible" }, { status: 500 });
  }

  const validClassIds = new Set((classes ?? []).map((item) => item.id));
  normalized.forEach((row) => {
    if (!validClassIds.has(row.classe_id)) {
      const sourceRow = sourceRows.get(row) ?? 0;
      errors.push({ row: sourceRow, error: "classe_inconnue_ou_incompatible" });
    }
  });

  if (errors.length > 0) {
    return respond({
      error: "import_refuse",
      total: body.rows.length,
      validRows: 0,
      invalidRows: body.rows.length,
      errors,
    }, 422);
  }

  if (body.mode === "preview") {
    return respond({
      ok: true,
      preview: true,
      total: normalized.length,
      validRows: normalized.length,
      invalidRows: 0,
    });
  }

  const { data, error } = await access.supabase.from("students")
    .insert(normalized)
    .select("id,matricule");

  if (error) {
    return respond({
      error: error.code === "23505" ? "identifiant_duplique" : "import_impossible",
    }, error.code === "23505" ? 409 : 500);
  }

  return respond({
    ok: true,
    imported: data?.length ?? 0,
    matricules: (data ?? []).map((student) => student.matricule),
    total: normalized.length,
  }, 201);
}
