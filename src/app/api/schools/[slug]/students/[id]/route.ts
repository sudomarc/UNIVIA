import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { resolveStudentPhotoUrlServer } from "@/lib/student-photo-url";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";
import { checkStudentHistory, evaluateStudentDeletion } from "@/lib/student-deletion";

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function validateAcademicWrite(authResult: Awaited<ReturnType<typeof resolveSchoolAccess>>) {
  if (!authResult.ok) return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  const { access } = authResult;
  if (!roleCanAccess(access.role, "academic_write")) {
    return NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 });
  }
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }
  return null;
}

export async function GET(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "etudiant_invalide" }, { status: 400 });

  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!["director", "admin", "registrar", "teacher"].includes(access.role)) {
    return NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 });
  }

  // Vérifier l'entitlement pour le module academic
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:students:get" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const columns = access.role === "teacher"
    ? "id,nom,prenom,matricule,code_qr,classe_id,created_at,photo_url"
    : "id,nom,prenom,matricule,code_qr,classe_id,email,telephone,photo_url,archived_at,created_at";

  const { data, error } = await access.supabase.from("students")
    .select(columns)
    .eq("id", id)
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .maybeSingle<{
      id: string;
      nom: string;
      prenom: string | null;
      matricule: string | null;
      code_qr: string;
      classe_id: string;
      email?: string | null;
      telephone?: string | null;
      photo_url: string | null;
      archived_at?: string | null;
      created_at: string;
    }>();

  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "etudiant_introuvable" }, { status: 404 });

  // Résoudre l'URL de photo côté serveur
  const supabaseAdmin = createSupabaseAdmin();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const photoUrl = await resolveStudentPhotoUrlServer(
    data.photo_url ?? null,
    supabaseAdmin,
    access.school.id,
    supabaseUrl
  );
  const studentWithPhoto = {
    ...data,
    photo_url: photoUrl,
  };

  const response = NextResponse.json({ student: studentWithPhoto });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "etudiant_invalide" }, { status: 400 });

  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const permissionCheck = await validateAcademicWrite(auth);
  if (permissionCheck) return permissionCheck;
  const { access } = auth;

  const rateLimit = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:students:patch" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  const body = payload as Record<string, unknown>;
  const changes: Record<string, unknown> = {};

  if (body.nom !== undefined) {
    if (typeof body.nom !== "string" || !body.nom.trim() || body.nom.trim().length > 100) return NextResponse.json({ error: "nom_invalide" }, { status: 400 });
    changes.nom = body.nom.trim();
  }
  if (body.prenom !== undefined) {
    if (body.prenom !== null && (typeof body.prenom !== "string" || body.prenom.trim().length > 100)) return NextResponse.json({ error: "prenom_invalide" }, { status: 400 });
    changes.prenom = typeof body.prenom === "string" ? body.prenom.trim() || null : null;
  }
  if (body.email !== undefined) {
    if (body.email !== null && body.email !== "" && (typeof body.email !== "string" || !isValidEmailAddress(body.email.trim()))) return NextResponse.json({ error: "email_invalide" }, { status: 400 });
    changes.email = typeof body.email === "string" && body.email.trim() ? body.email.trim().toLowerCase() : null;
  }
  if (body.telephone !== undefined) {
    if (body.telephone !== null && (typeof body.telephone !== "string" || body.telephone.trim().length > 32)) return NextResponse.json({ error: "telephone_invalide" }, { status: 400 });
    changes.telephone = typeof body.telephone === "string" ? body.telephone.trim() || null : null;
  }
  if (body.classe_id !== undefined) {
    if (typeof body.classe_id !== "string" || !UUID.test(body.classe_id)) return NextResponse.json({ error: "classe_invalide" }, { status: 400 });
    const { data: current } = await access.supabase.from("students").select("is_demo").eq("id", id).eq("school_id", access.school.id).maybeSingle();
    const { data: nextClass } = await access.supabase.from("classes").select("is_demo").eq("id", body.classe_id).eq("school_id", access.school.id).is("archived_at", null).maybeSingle();
    if (!current || !nextClass || Boolean(current.is_demo) !== Boolean(nextClass.is_demo)) return NextResponse.json({ error: "classe_invalide" }, { status: 400 });
    changes.classe_id = body.classe_id;
  }
  if (body.is_demo !== undefined) {
    return NextResponse.json({ error: "demo_flag_immutable" }, { status: 403 });
  }
  if (body.archived !== undefined) {
    if (typeof body.archived !== "boolean") return NextResponse.json({ error: "statut_invalide" }, { status: 400 });
    changes.archived_at = body.archived ? new Date().toISOString() : null;
  }
  if (Object.keys(changes).length === 0) return NextResponse.json({ error: "aucune_modification" }, { status: 400 });

  const { data, error } = await access.supabase.from("students").update({ ...changes, updated_at: new Date().toISOString() })
    .eq("id", id).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).select("id,nom,prenom,matricule,code_qr,classe_id,email,telephone,photo_url,archived_at,is_demo,created_at").single();
  if (error) return NextResponse.json({ error: error.code === "23505" ? "identifiant_duplice" : "modification_impossible" }, { status: error.code === "23505" ? 409 : 500 });

  // Résoudre l'URL de photo côté serveur
  if (data) {
    const supabaseAdmin = createSupabaseAdmin();
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    data.photo_url = await resolveStudentPhotoUrlServer(
      data.photo_url ?? null,
      supabaseAdmin,
      access.school.id,
      supabaseUrl
    );
  }

  const response = NextResponse.json({ student: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "etudiant_invalide" }, { status: 400 });

  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const permissionCheck = await validateAcademicWrite(auth);
  if (permissionCheck) return permissionCheck;
  const { access } = auth;

  const rateLimit = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:students:delete" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "confirmation_requise" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || (payload as { confirmation?: unknown }).confirmation !== "SUPPRIMER DEFINITIVEMENT") {
    return NextResponse.json({ error: "confirmation_requise" }, { status: 400 });
  }

  // Un étudiant porteur d'historique (paiements, échéanciers, crédits,
  // bourses, inscriptions, présences, notes, résultats, documents…) ne peut
  // pas être supprimé physiquement : les cascades ON DELETE détruiraient
  // les données financières et académiques liées. On impose l'archivage via
  // PATCH { archived: true } à la place. La garde est fail-closed : une
  // vérification impossible refuse la suppression (jamais l'inverse).
  const { data: existing, error: readError } = await access.supabase.from("students")
    .select("id").eq("id", id).eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo).maybeSingle();
  if (readError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!existing) return NextResponse.json({ error: "etudiant_introuvable" }, { status: 404 });

  const decision = evaluateStudentDeletion(
    await checkStudentHistory(access.supabase, access.school.id, id)
  );
  if (!decision.allowed && decision.reason === "history_check_failed") {
    return NextResponse.json(
      { error: "verification_historique_impossible", hint: "archivez_le_dossier" },
      { status: 503 }
    );
  }
  if (!decision.allowed) {
    return NextResponse.json(
      { error: "suppression_historique_interdite", hint: "archivez_le_dossier" },
      { status: 409 }
    );
  }

  const { error } = await access.supabase.from("students").delete().eq("id", id).eq("school_id", access.school.id).eq("is_demo", access.school.is_demo);
  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  const response = NextResponse.json({ ok: true, history_deleted: false });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}