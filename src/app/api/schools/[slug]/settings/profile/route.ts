import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { canManageSettings, validateSchoolProfileInput } from "@/lib/settings-hub";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ slug: string }> };

/**
 * PATCH /api/schools/[slug]/settings/profile — profil de l'établissement.
 *
 * Director/admin uniquement, propre école uniquement (l'id vient du
 * membership résolu, jamais du corps de la requête). Aucun verrou
 * d'abonnement : corriger son adresse ne doit pas exiger un abonnement
 * actif. Le slug et le statut ne sont pas modifiables ici.
 */
export async function PATCH(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!canManageSettings(access.role)) {
    return NextResponse.json({ error: "permission_parametres_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:settings:profile" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const patch = validateSchoolProfileInput(body);
  if (!patch) return NextResponse.json({ error: "profil_invalide" }, { status: 400 });
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "aucun_champ" }, { status: 400 });
  }

  const { data, error } = await access.supabase
    .from("schools")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", access.school.id)
    .select("id,name,slug,contact_email,phone,address,website,logo_url")
    .single();
  if (error || !data) {
    // Colonnes/policy absentes tant que la migration du hub n'est pas
    // appliquée en Production (sauvegarde + accord de Patrick requis).
    const migrationMissing =
      error?.code === "42703" || error?.code === "PGRST204" || error?.code === "42501";
    return NextResponse.json(
      { error: migrationMissing ? "profil_migration_requise" : "profil_non_enregistre" },
      { status: migrationMissing ? 503 : 500 }
    );
  }

  // Trace d'audit best-effort (service_role, synthèse sans données) :
  // un échec de journalisation ne doit pas annuler la mise à jour faite.
  try {
    const admin = createSupabaseAdmin();
    await admin.from("audit_logs").insert({
      actor_id: access.userId,
      actor_role: access.role,
      action: "UPDATE",
      entity_table: "schools",
      entity_id: access.school.id,
      school_id: access.school.id,
      reason: "settings_profile_update",
    });
  } catch {
    // Journal indisponible : la modification reste valable.
  }

  const response = NextResponse.json({
    school: {
      id: data.id as string,
      name: data.name as string,
      slug: data.slug as string,
      contact_email: (data.contact_email as string | null) ?? null,
      phone: (data.phone as string | null) ?? null,
      address: (data.address as string | null) ?? null,
      website: (data.website as string | null) ?? null,
      logo_url: (data.logo_url as string | null) ?? null,
    },
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
