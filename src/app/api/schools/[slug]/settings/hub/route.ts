import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { DEFAULT_LOCALIZATION, type SchoolLocalizationSettings } from "@/lib/localization";
import {
  canManageSettings,
  freshnessStatus,
  licenceStatus,
  LICENCE_GRACE_DAYS,
  type SettingsHubData,
  type SettingsHubLicenceStatus,
  type SettingsHubSchool,
} from "@/lib/settings-hub";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { fetchSettingsAudit } from "../audit-query";

type Context = { params: Promise<{ slug: string }> };

/**
 * GET /api/schools/[slug]/settings/hub — hub Paramètres (lecture).
 *
 * Tout membre staff actif de l'école peut le consulter ; le journal
 * d'audit n'est rempli que pour director/admin. Élèves et parents n'ont
 * pas de school_membership : resolveSchoolAccess les refuse.
 *
 * AUCUN verrou d'abonnement/entitlement : une école sans abonnement
 * actif doit pouvoir ouvrir ses paramètres (licence en lecture seule).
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

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:settings:hub" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const now = new Date();

  const [school, localization, years, licence, sync, audit] = await Promise.all([
    fetchSchoolProfile(access),
    fetchLocalization(access),
    fetchAcademicYears(access),
    fetchLicenceStatus(access, now),
    fetchSyncStatus(access, now),
    canManageSettings(access.role)
      ? fetchSettingsAudit(access, 20).then((result) => result.audit)
      : Promise.resolve([]),
  ]);

  const currentYear =
    years.find((year) => year.is_current) ?? years[0] ?? null;
  const periods = currentYear ? await fetchAcademicPeriods(access, currentYear.id) : [];

  const data: SettingsHubData = {
    school,
    localization,
    academic: {
      currentYear: currentYear
        ? {
            id: currentYear.id,
            label: currentYear.label,
            starts_on: currentYear.start_date,
            ends_on: currentYear.end_date,
          }
        : null,
      years: years.map((year) => ({
        id: year.id,
        label: year.label,
        starts_on: year.start_date,
        ends_on: year.end_date,
      })),
      periods,
    },
    status: {
      licence,
      sync,
      // Sauvegarde : information du poste desktop local, inconnue du
      // cloud. On affiche « unknown », jamais un faux « ok ».
      backup: { state: "unknown", lastBackupAt: null },
    },
    audit,
  };

  const response = NextResponse.json(data);
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

type SchoolAccess = Awaited<ReturnType<typeof resolveSchoolAccess>> & { ok: true };
type Access = SchoolAccess["access"];

/**
 * Profil établissement. Les colonnes contact_* arrivent avec la migration
 * du hub Paramètres : tant qu'elle n'est pas appliquée, on retombe sur
 * les colonnes de base avec des champs null plutôt que d'échouer.
 */
async function fetchSchoolProfile(access: Access): Promise<SettingsHubSchool> {
  const base: SettingsHubSchool = {
    id: access.school.id,
    name: access.school.name,
    slug: access.school.slug,
    contact_email: null,
    phone: null,
    address: null,
    website: null,
    logo_url: null,
  };
  const { data, error } = await access.supabase
    .from("schools")
    .select("id,name,slug,contact_email,phone,address,website,logo_url")
    .eq("id", access.school.id)
    .maybeSingle();
  // Colonnes absentes (migration non appliquée) ou lecture refusée :
  // profil de base, champs de contact null — le hub reste utilisable.
  if (error || !data) return base;
  return {
    id: data.id as string,
    name: data.name as string,
    slug: data.slug as string,
    contact_email: (data.contact_email as string | null) ?? null,
    phone: (data.phone as string | null) ?? null,
    address: (data.address as string | null) ?? null,
    website: (data.website as string | null) ?? null,
    logo_url: (data.logo_url as string | null) ?? null,
  };
}

async function fetchLocalization(access: Access): Promise<SchoolLocalizationSettings> {
  const { data } = await access.supabase
    .from("school_settings")
    .select("school_id,timezone,locale,currency_code,currency_symbol,currency_decimals,date_format,time_format,datetime_format,number_format,week_start")
    .eq("school_id", access.school.id)
    .maybeSingle();
  return {
    school_id: access.school.id,
    school_name: access.school.name,
    slug: access.school.slug,
    timezone: data?.timezone ?? DEFAULT_LOCALIZATION.timezone,
    locale: data?.locale ?? DEFAULT_LOCALIZATION.locale,
    currency_code: data?.currency_code ?? DEFAULT_LOCALIZATION.currency_code,
    currency_symbol: data?.currency_symbol ?? DEFAULT_LOCALIZATION.currency_symbol,
    currency_decimals: data?.currency_decimals ?? DEFAULT_LOCALIZATION.currency_decimals,
    date_format: data?.date_format ?? DEFAULT_LOCALIZATION.date_format,
    time_format: data?.time_format ?? DEFAULT_LOCALIZATION.time_format,
    datetime_format: data?.datetime_format ?? DEFAULT_LOCALIZATION.datetime_format,
    number_format: data?.number_format ?? DEFAULT_LOCALIZATION.number_format,
    week_start: data?.week_start ?? DEFAULT_LOCALIZATION.week_start,
  };
}

type AcademicYearRow = {
  id: string;
  label: string;
  start_date: string | null;
  end_date: string | null;
  is_current: boolean;
};

async function fetchAcademicYears(access: Access): Promise<AcademicYearRow[]> {
  const { data, error } = await access.supabase
    .from("academic_years")
    .select("id,label,start_date,end_date,is_current")
    .eq("school_id", access.school.id)
    .order("start_date", { ascending: false });
  if (error || !data) return [];
  return data as AcademicYearRow[];
}

async function fetchAcademicPeriods(access: Access, academicYearId: string) {
  const { data, error } = await access.supabase
    .from("academic_periods")
    .select("id,label,start_date,end_date,is_active")
    .eq("school_id", access.school.id)
    .eq("academic_year_id", academicYearId)
    .order("sequence")
    .order("start_date");
  if (error || !data) return [];
  return data.map((period) => ({
    id: period.id as string,
    label: period.label as string,
    starts_on: (period.start_date as string | null) ?? null,
    ends_on: (period.end_date as string | null) ?? null,
    is_active: period.is_active === true,
  }));
}

/**
 * Licence en lecture seule, depuis l'abonnement cloud. Sans ligne
 * d'abonnement : état "none" (le hub reste ouvert). Erreur de lecture :
 * "unknown", jamais un faux état.
 */
async function fetchLicenceStatus(access: Access, now: Date): Promise<SettingsHubLicenceStatus> {
  const { data, error } = await access.supabase
    .from("school_subscriptions")
    .select("status,current_period_end,trial_end,grace_period_days,plans ( name )")
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (error) {
    return {
      state: "unknown",
      daysRemaining: null,
      expiresAt: null,
      graceDays: LICENCE_GRACE_DAYS,
      planName: null,
    };
  }
  if (!data) {
    return { ...licenceStatus(null, LICENCE_GRACE_DAYS, now), planName: null };
  }
  const plan = Array.isArray(data.plans) ? data.plans[0] : data.plans;
  const planName = (plan?.name as string | undefined) ?? null;
  const graceDays =
    typeof data.grace_period_days === "number" ? data.grace_period_days : LICENCE_GRACE_DAYS;
  const expiresAt =
    data.status === "trial"
      ? ((data.trial_end as string | null) ?? (data.current_period_end as string | null))
      : (data.current_period_end as string | null);
  const status = licenceStatus(expiresAt, graceDays, now);
  // Résilié/suspendu : plus d'accès même si la période n'est pas terminée.
  if (data.status === "cancelled" || data.status === "paused") {
    return { ...status, state: "expired", planName };
  }
  return { ...status, planName };
}

/**
 * Dernière synchronisation du serveur local de l'école. Le registre des
 * licences n'a aucune policy de lecture : lecture service_role côté
 * serveur uniquement, scopée à cette école, seule colonne last_sync_at
 * exposée. Indisponible → "unknown".
 */
async function fetchSyncStatus(access: Access, now: Date) {
  try {
    const admin = createSupabaseAdmin();
    const { data, error } = await admin
      .from("univia_licence_registry")
      .select("last_sync_at")
      .in("school_id", [access.school.id, access.school.slug])
      .limit(1)
      .maybeSingle();
    if (error) return { state: "unknown" as const, lastSyncAt: null };
    if (!data) return { state: "never" as const, lastSyncAt: null };
    const freshness = freshnessStatus(data.last_sync_at as string | null, now);
    return { state: freshness.state, lastSyncAt: freshness.lastAt };
  } catch {
    return { state: "unknown" as const, lastSyncAt: null };
  }
}
