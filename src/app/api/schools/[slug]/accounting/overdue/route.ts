import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { loadFinanceContext } from "@/lib/finance-overdue";

type Context = { params: Promise<{ slug: string }> };

/**
 * GET /api/schools/[slug]/accounting/overdue
 *
 * - Comptabilité (`student_finance_read`) : détail par élève/frais.
 * - Direction/Administration (`finance_read`) : agrégats uniquement, sans nom
 *   d'élève, sans frais et sans détail de relance.
 * - Tout autre rôle : 403.
 *
 * Aucune écriture, aucun blocage, aucune sanction.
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

  const detailed = roleCanAccess(access.role, "student_finance_read");
  if (!detailed && !roleCanAccess(access.role, "finance_read")) {
    return NextResponse.json({ error: "permission_finance_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:overdue",
  });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const annee = request.nextUrl.searchParams.get("annee_scolaire") ?? undefined;
  if (annee && !/^\d{4}-\d{4}$/.test(annee)) {
    return NextResponse.json({ error: "annee_scolaire_invalide" }, { status: 400 });
  }

  try {
    const finance = await loadFinanceContext(access, { annee_scolaire: annee });
    const payload = detailed
      ? {
          school: { id: access.school.id, slug: access.school.slug, name: access.school.name },
          today: finance.today,
          timezone: finance.timezone,
          totals: finance.report.totals,
          par_statut: finance.report.par_statut,
          obligations: finance.report.obligations,
        }
      : {
          school: { id: access.school.id, slug: access.school.slug, name: access.school.name },
          today: finance.today,
          timezone: finance.timezone,
          totals: finance.report.totals,
          par_statut: finance.report.par_statut,
          detail: "reserve_comptabilite",
        };

    const response = NextResponse.json(payload);
    if (access.session) setSessionCookies(response, access.session);
    return response;
  } catch {
    return NextResponse.json({ error: "echeances_indisponibles" }, { status: 500 });
  }
}
