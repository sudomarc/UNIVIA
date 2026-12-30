import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { canManageSettings } from "@/lib/settings-hub";
import { fetchSettingsAudit } from "../audit-query";

type Context = { params: Promise<{ slug: string }> };

/**
 * GET /api/schools/[slug]/settings/audit — journal d'audit (synthèse).
 * Director/admin uniquement, propre école, 20 dernières entrées.
 * Aucun verrou d'abonnement.
 */
export async function GET(request: NextRequest, context: Context) {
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

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:settings:audit" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { audit, error } = await fetchSettingsAudit(access, 20);
  if (error) return NextResponse.json({ error: "audit_indisponible" }, { status: 500 });

  const response = NextResponse.json({ audit });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
