import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { validateDepense } from "@/lib/comptabilite";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ slug: string }> };

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "finance_write")) {
    return NextResponse.json({ error: "permission_finance_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:accounting:expense" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as {
    libelle?: unknown;
    categorie?: unknown;
    montant_gnf?: unknown;
    date_depense?: unknown;
    note?: unknown;
  };
  if (typeof body.libelle === "string" && body.libelle.trim().length > 160) {
    return NextResponse.json({ error: "libelle_invalide" }, { status: 400 });
  }
  if (typeof body.note === "string" && body.note.length > 500) {
    return NextResponse.json({ error: "note_invalide" }, { status: 400 });
  }

  const valid = validateDepense(body);
  if (!valid.ok) return NextResponse.json({ error: valid.error }, { status: 400 });

  const { data, error } = await access.supabase.from("expenses").insert({
    school_id: access.school.id,
    libelle: (body.libelle as string).trim(),
    categorie: body.categorie as string,
    montant_gnf: body.montant_gnf as number,
    date_depense: body.date_depense as string,
    note: typeof body.note === "string" ? body.note.trim() || null : null,
  }).select("id,libelle,categorie,montant_gnf,date_depense,note").single();

  if (error) return NextResponse.json({ error: "depense_impossible" }, { status: 500 });
  const response = NextResponse.json({ expense: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
