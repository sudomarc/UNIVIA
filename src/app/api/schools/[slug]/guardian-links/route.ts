import { NextResponse, type NextRequest } from "next/server";
import { requestAccessToken } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  buildGuardianShareMessage,
  buildGuardianShareUrl,
  computeGuardianLinkExpiry,
  generateGuardianMagicLinkToken,
  guardianLinkPortalEnabled,
  maskGuardianPhone,
  sanitizeGuardianShareOrigin,
} from "@/lib/guardian-magic-link";

type Context = { params: Promise<{ slug: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Liens parent sans compte (#591) — gestion établissement.
 *
 * POST   : crée un lien personnel expirable pour UN étudiant, après
 *          consentement enregistré et validation par le personnel
 *          (director/admin). Le token complet est renvoyé une seule
 *          fois, prêt à partager par WhatsApp/SMS ; seul son haché est
 *          stocké. Aucun envoi réel n'est effectué par le code.
 * PATCH  : révoque un lien (tracée : par, motif, date).
 *
 * Toutes deux exigent la double activation (#591) : environnement
 * serveur ET établissement, désactivée par défaut.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:guardian-links" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get("vc_refresh")?.value
  );
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error },
      { status: auth.status === 401 ? 401 : auth.status === 404 ? 404 : 403 }
    );
  }
  if (auth.access.role !== "director" && auth.access.role !== "admin") {
    return NextResponse.json({ error: "action_reservee_direction" }, { status: 403 });
  }

  const admin = createSupabaseAdmin();
  const { data: schoolRow, error: schoolError } = await admin
    .from("schools")
    .select("id,name,guardian_link_portal_enabled")
    .eq("id", auth.access.school.id)
    .maybeSingle();
  if (schoolError || !schoolRow) {
    return NextResponse.json({ error: "etablissement_introuvable" }, { status: 404 });
  }
  if (!guardianLinkPortalEnabled(process.env, schoolRow.guardian_link_portal_enabled)) {
    return NextResponse.json({ error: "module_dormant_desactive" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const studentId = typeof body.student_id === "string" ? body.student_id : "";
  if (!UUID.test(studentId)) {
    return NextResponse.json({ error: "etudiant_invalide" }, { status: 400 });
  }
  // Consentement enregistré par l'établissement à la création (#591) :
  // sans accord explicite, aucun lien n'est émis.
  if (body.consent_status !== "granted") {
    return NextResponse.json({ error: "consentement_requis" }, { status: 400 });
  }
  const rawScopes = Array.isArray(body.allowed_scopes) ? body.allowed_scopes : ["presence"];
  // Seuls les scopes réellement servis par la consultation par lien :
  // accorder "deadlines"/"communications" promettrait un contenu absent.
  const LINK_SCOPES = ["presence", "results_published"] as const;
  const scopes = LINK_SCOPES.filter((scope) => rawScopes.includes(scope));
  if (scopes.length === 0) {
    return NextResponse.json({ error: "scopes_invalides" }, { status: 400 });
  }
  const phoneHint = maskGuardianPhone(
    typeof body.phone === "string" ? body.phone : null
  );
  if (typeof body.phone === "string" && body.phone.trim() !== "" && !phoneHint) {
    return NextResponse.json({ error: "telephone_invalide" }, { status: 400 });
  }
  const ttlDays = typeof body.ttl_days === "number" ? body.ttl_days : undefined;
  const expiresAt = computeGuardianLinkExpiry(new Date(), ttlDays);

  const { data: student } = await admin
    .from("students")
    .select("id,nom,prenom,school_id")
    .eq("id", studentId)
    .eq("school_id", auth.access.school.id)
    .maybeSingle();
  if (!student) {
    return NextResponse.json({ error: "etudiant_introuvable" }, { status: 404 });
  }

  // Origine de partage validée AVANT création : aucun domaine inventé
  // en repli (un lien vers un domaine non attaché serait inutilisable).
  const origin = sanitizeGuardianShareOrigin(
    request.headers.get("origin") ??
      process.env.NEXT_PUBLIC_APP_URL ??
      process.env.NEXT_PUBLIC_SITE_URL
  );
  if (!origin) {
    return NextResponse.json(
      { error: "configuration_lien_indisponible" },
      { status: 503 }
    );
  }

  const now = new Date();
  const token = generateGuardianMagicLinkToken();
  const { data: link, error: insertError } = await admin
    .from("guardian_magic_links")
    .insert({
      school_id: auth.access.school.id,
      student_id: studentId,
      token_hash: token.tokenHash,
      token_preview: token.tokenPreview,
      phone_hint: phoneHint,
      status: "active",
      allowed_scopes: scopes,
      consent_status: "granted",
      consent_recorded_by: auth.access.userId,
      consent_recorded_at: now.toISOString(),
      validated_by: auth.access.userId,
      validated_at: now.toISOString(),
      expires_at: expiresAt,
      created_by: auth.access.userId,
    })
    .select("id,token_preview,allowed_scopes,expires_at,status")
    .single();
  if (insertError || !link) {
    return NextResponse.json({ error: "creation_lien_impossible" }, { status: 500 });
  }

  const shareUrl = buildGuardianShareUrl(origin, token.token);
  const studentName = [student.prenom, student.nom].filter(Boolean).join(" ");
  return NextResponse.json(
    {
      link,
      // Le token complet n'apparaît qu'ici, une seule fois.
      token: token.token,
      share_url: shareUrl,
      share_message: buildGuardianShareMessage({
        schoolName: schoolRow.name,
        studentName: studentName || "votre enfant",
        shareUrl,
        expiresAt: expiresAt,
      }),
      student: { id: student.id, name: studentName },
    },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:guardian-links" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get("vc_refresh")?.value
  );
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error },
      { status: auth.status === 401 ? 401 : auth.status === 404 ? 404 : 403 }
    );
  }
  if (auth.access.role !== "director" && auth.access.role !== "admin") {
    return NextResponse.json({ error: "action_reservee_direction" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const linkId = typeof body.link_id === "string" ? body.link_id : "";
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!UUID.test(linkId) || reason.length < 3 || reason.length > 500) {
    return NextResponse.json({ error: "parametres_revocation_invalides" }, { status: 400 });
  }

  const admin = createSupabaseAdmin();
  const now = new Date().toISOString();
  const { data, error } = await admin
    .from("guardian_magic_links")
    .update({
      status: "revoked",
      revoked_by: auth.access.userId,
      revoked_at: now,
      revocation_reason: reason,
    })
    .eq("id", linkId)
    .eq("school_id", auth.access.school.id)
    .eq("status", "active")
    .select("id,status,revoked_at")
    .maybeSingle();
  if (error) {
    return NextResponse.json({ error: "revocation_impossible" }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "lien_introuvable" }, { status: 404 });
  }
  return NextResponse.json({ link: data }, { headers: { "Cache-Control": "no-store" } });
}
