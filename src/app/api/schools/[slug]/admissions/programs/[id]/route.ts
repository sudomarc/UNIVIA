import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess, type SchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";
import {
  canAdministerCatalogue,
  cataloguePublicationTransition,
  catalogueState,
  parseCataloguePublicationAction,
} from "@/lib/public-catalogue";

/**
 * PATCH /api/schools/[slug]/admissions/programs/[id] (#174)
 * Publication / dépublication / archivage d'une entrée du catalogue.
 * Direction/admin/admissions uniquement, tenant revérifié serveur.
 * Le passage non publié -> publié incrémente publication_version et
 * pose published_at par trigger DB ; un rejeu déjà publié est sans
 * effet. Les périodes restent contrôlées par l'horloge serveur dans
 * la projection publique.
 */

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const COLUMNS =
  "id,is_published,archived_at,publication_version,published_at,application_opens_at,application_closes_at";

function isNotDeployed(code: string | undefined): boolean {
  return code === "42703" || code === "PGRST204" || code === "42501";
}

async function requireAdmissionsEntitlement(access: SchoolAccess) {
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "admissions");
  if (entitlementCheck.ok) return null;
  return NextResponse.json(
    { error: entitlementCheck.error },
    { status: entitlementCheck.status }
  );
}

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
  if (!canAdministerCatalogue(access.role)) {
    return NextResponse.json({ error: "permission_catalogue_requise" }, { status: 403 });
  }
  const entitlementResponse = await requireAdmissionsEntitlement(access);
  if (entitlementResponse) return entitlementResponse;

  const { data, error } = await access.supabase
    .from("admission_programs")
    .select(COLUMNS)
    .eq("id", id)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (error) {
    const missing = isNotDeployed(error.code);
    return NextResponse.json(
      { error: missing ? "fonctionnalite_non_deployee" : "catalogue_indisponible" },
      { status: missing ? 503 : 500 }
    );
  }
  if (!data) return NextResponse.json({ error: "programme_catalogue_introuvable" }, { status: 404 });

  const response = NextResponse.json({ catalogue_entry: { ...data, etat: catalogueState(data, new Date()) } });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!canAdministerCatalogue(access.role)) {
    return NextResponse.json({ error: "permission_catalogue_requise" }, { status: 403 });
  }
  const entitlementResponse = await requireAdmissionsEntitlement(access);
  if (entitlementResponse) return entitlementResponse;

  const rateLimit = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "tenant:admissions:catalogue-admin:delete",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const { count } = await access.supabase
    .from("applications")
    .select("id", { count: "exact", head: true })
    .eq("admission_program_id", id)
    .eq("school_id", access.school.id);
  if ((count ?? 0) > 0) {
    return NextResponse.json({ error: "programme_avec_candidatures" }, { status: 409 });
  }

  const { error } = await access.supabase
    .from("admission_programs")
    .delete()
    .eq("id", id)
    .eq("school_id", access.school.id);
  if (error) {
    const missing = isNotDeployed(error.code);
    return NextResponse.json(
      { error: missing ? "fonctionnalite_non_deployee" : "suppression_impossible" },
      { status: missing ? 503 : 500 }
    );
  }

  const response = NextResponse.json({ ok: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!canAdministerCatalogue(access.role)) {
    return NextResponse.json({ error: "permission_catalogue_requise" }, { status: 403 });
  }
  const entitlementResponse = await requireAdmissionsEntitlement(access);
  if (entitlementResponse) return entitlementResponse;

  const rateLimit = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:admissions:catalogue-admin:publish",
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
  const parsed = parseCataloguePublicationAction(
    (payload as Record<string, unknown>).action
  );
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const { data: current, error: currentError } = await access.supabase
    .from("admission_programs")
    .select(COLUMNS)
    .eq("id", id)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (currentError) {
    const missing = isNotDeployed(currentError.code);
    return NextResponse.json(
      { error: missing ? "fonctionnalite_non_deployee" : "catalogue_indisponible" },
      { status: missing ? 503 : 500 }
    );
  }
  if (!current) {
    return NextResponse.json(
      { error: "programme_catalogue_introuvable" },
      { status: 404 }
    );
  }

  const now = new Date();
  const transition = cataloguePublicationTransition(current, parsed.action, now);
  if (transition.unchanged) {
    const response = NextResponse.json({
      catalogue_entry: { ...current, etat: catalogueState(current, now) },
      unchanged: true,
    });
    if (access.session) setSessionCookies(response, access.session);
    return response;
  }

  const { data, error } = await access.supabase
    .from("admission_programs")
    .update({
      is_published: transition.is_published,
      archived_at: transition.archived_at,
    })
    .eq("id", id)
    .eq("school_id", access.school.id)
    .eq("publication_version", current.publication_version)
    .select(COLUMNS)
    .maybeSingle();
  if (error) {
    const missing = isNotDeployed(error.code);
    return NextResponse.json(
      {
        error: missing
          ? "fonctionnalite_non_deployee"
          : "publication_catalogue_impossible",
      },
      { status: missing ? 503 : 500 }
    );
  }
  if (!data) {
    return NextResponse.json(
      { error: "programme_catalogue_deja_modifie" },
      { status: 409 }
    );
  }

  const response = NextResponse.json({
    catalogue_entry: { ...data, etat: catalogueState(data, now) },
    unchanged: false,
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
