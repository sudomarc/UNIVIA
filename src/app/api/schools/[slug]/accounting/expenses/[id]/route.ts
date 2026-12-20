import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { validateDepense } from "@/lib/comptabilite";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "depense_invalide" }, { status: 400 });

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

  const { data, error } = await access.supabase.from("expenses")
    .select("id,libelle,categorie,montant_gnf,date_depense,note,created_at,updated_at,corrected_by,corrected_at,correction_reason,cancelled_at,cancelled_by,cancellation_reason")
    .eq("id", id).eq("school_id", access.school.id).maybeSingle();
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "depense_introuvable" }, { status: 404 });

  const response = NextResponse.json({ expense: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "depense_invalide" }, { status: 400 });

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

  const rateLimit = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:accounting:expense-patch" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;

  const { data: existing, error: readError } = await access.supabase.from("expenses")
    .select("id,cancelled_at")
    .eq("id", id).eq("school_id", access.school.id).maybeSingle();
  if (readError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!existing) return NextResponse.json({ error: "depense_introuvable" }, { status: 404 });
  if (existing.cancelled_at) {
    return NextResponse.json({ error: "depense_annulee" }, { status: 409 });
  }

  // Motif obligatoire pour toute correction (traçabilité).
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < 3 || reason.length > 500) {
    return NextResponse.json({ error: "motif_requis" }, { status: 400 });
  }

  // Annulation (soft) : la ligne est conservée, marquée annulée.
  if (body.cancel === true) {
    const { data, error } = await access.supabase.from("expenses").update({
      cancelled_at: new Date().toISOString(),
      cancelled_by: access.userId,
      cancellation_reason: reason,
      updated_at: new Date().toISOString(),
    }).eq("id", id).eq("school_id", access.school.id)
      .select("id,libelle,categorie,montant_gnf,date_depense,note,created_at,updated_at,corrected_by,corrected_at,correction_reason,cancelled_at,cancelled_by,cancellation_reason").single();
    if (error) return NextResponse.json({ error: "annulation_impossible" }, { status: 500 });
    const response = NextResponse.json({ expense: data });
    if (access.session) setSessionCookies(response, access.session);
    return response;
  }

  // Correction : champs optionnels + motif obligatoire.
  const changes: Record<string, unknown> = {};
  if (body.libelle !== undefined) {
    if (typeof body.libelle !== "string" || !body.libelle.trim() || body.libelle.trim().length > 160) {
      return NextResponse.json({ error: "libelle_invalide" }, { status: 400 });
    }
    changes.libelle = body.libelle.trim();
  }
  if (body.categorie !== undefined) {
    if (typeof body.categorie !== "string") return NextResponse.json({ error: "categorie_invalide" }, { status: 400 });
    changes.categorie = body.categorie;
  }
  if (body.montant_gnf !== undefined) {
    if (typeof body.montant_gnf !== "number" || !Number.isSafeInteger(body.montant_gnf) || body.montant_gnf <= 0) {
      return NextResponse.json({ error: "montant_invalide" }, { status: 400 });
    }
    changes.montant_gnf = body.montant_gnf;
  }
  if (body.date_depense !== undefined) {
    if (typeof body.date_depense !== "string") return NextResponse.json({ error: "date_invalide" }, { status: 400 });
    changes.date_depense = body.date_depense;
  }
  if (body.note !== undefined) {
    if (body.note !== null && (typeof body.note !== "string" || body.note.length > 500)) {
      return NextResponse.json({ error: "note_invalide" }, { status: 400 });
    }
    changes.note = typeof body.note === "string" ? body.note.trim() || null : null;
  }
  if (Object.keys(changes).length === 0) {
    return NextResponse.json({ error: "aucune_modification" }, { status: 400 });
  }

  const valid = validateDepense({ ...body, libelle: changes.libelle ?? body.libelle, categorie: changes.categorie ?? body.categorie, montant_gnf: changes.montant_gnf ?? body.montant_gnf, date_depense: changes.date_depense ?? body.date_depense });
  // validateDepense requires all fields; only run full validation when all are provided.
  if (body.libelle !== undefined && body.categorie !== undefined && body.montant_gnf !== undefined && body.date_depense !== undefined) {
    if (!valid.ok) return NextResponse.json({ error: valid.error }, { status: 400 });
  }

  changes.corrected_by = access.userId;
  changes.corrected_at = new Date().toISOString();
  changes.correction_reason = reason;
  changes.updated_at = new Date().toISOString();

  const { data, error } = await access.supabase.from("expenses").update(changes)
    .eq("id", id).eq("school_id", access.school.id)
    .select("id,libelle,categorie,montant_gnf,date_depense,note,created_at,updated_at,corrected_by,corrected_at,correction_reason,cancelled_at,cancelled_by,cancellation_reason").single();
  if (error) return NextResponse.json({ error: "correction_impossible" }, { status: 500 });

  const response = NextResponse.json({ expense: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
