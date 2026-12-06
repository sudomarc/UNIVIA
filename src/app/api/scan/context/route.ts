import { NextResponse, type NextRequest } from "next/server";
import {
  REFRESH_COOKIE,
  requestAccessToken,
  createServerSupabase,
} from "@/lib/auth";
import { isCourseActive, schoolInstant } from "@/lib/time";
import { requireModuleAccess, type EntitlementError } from "@/lib/entitlements";

/**
 * GET /api/scan/context — contexte de pointage de l'agent :
 * classes, cours du jour scolaire (Conakry) avec heures et statut actif.
 * Source de l'écran « contexte » de la PWA. Auth admin requise.
 */

function handleEntitlementError(error: EntitlementError): NextResponse {
  return NextResponse.json(
    { error: error.message, details: error.details },
    { status: error.status }
  );
}

async function getScanContextEntitlements(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  if (!accessToken) {
    const { EntitlementError } = await import("@/lib/entitlements");
    throw new EntitlementError("session_requise", 401, {});
  }
  try {
    return await requireModuleAccess(accessToken, {
      requiredModule: "academic",
      requiredCapability: "academic_read",
    });
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) throw e;
    const { EntitlementError } = await import("@/lib/entitlements");
    throw new EntitlementError("verification_entitlements_echouee", 500, {});
  }
}

export async function GET(request: NextRequest) {
  let entitlementsResult;
  try {
    entitlementsResult = await getScanContextEntitlements(request);
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) return handleEntitlementError(e);
    throw e;
  }

  const schoolId = entitlementsResult.schoolId;
  const accessToken = requestAccessToken(request)!;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  const supabase = createServerSupabase(accessToken);

  const { data: schoolSettings } = await supabase
    .from("school_settings")
    .select("timezone")
    .eq("school_id", schoolId)
    .maybeSingle();
  const timezone = schoolSettings?.timezone ?? "Africa/Conakry";
  const now = schoolInstant(new Date(), timezone);
  const [classesRes, coursesRes] = await Promise.all([
    supabase.from("classes").select("id, nom").eq("school_id", schoolId).eq("is_demo", false).is("archived_at", null).order("nom"),
    supabase
      .from("courses")
      .select("id, nom, classe_id, salle, jour_semaine, heure_debut, heure_fin")
      .eq("school_id", schoolId)
      .eq("jour_semaine", now.jourSemaine)
      .eq("is_demo", false)
      .is("archived_at", null)
      .order("heure_debut"),
  ]);
  if (classesRes.error || coursesRes.error) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  const courses = (coursesRes.data ?? []) as Array<{
    id: string;
    nom: string;
    classe_id: string;
    salle: string | null;
    heure_debut: string;
    heure_fin: string;
  }>;

  const response = NextResponse.json({
    jour: now.jour,
    heure: now.heure,
    fuseau: timezone,
    classes: classesRes.data ?? [],
    cours: courses.map((c) => ({
      ...c,
      actif: isCourseActive(c.heure_debut, c.heure_fin, now),
    })),
  });
  const authModule = await import("@/lib/auth");
  const authCheck = await authModule.requireAdmin(accessToken, refreshToken);
  if (authCheck.ok && authCheck.session) authModule.setSessionCookies(response, authCheck.session);
  return response;
}