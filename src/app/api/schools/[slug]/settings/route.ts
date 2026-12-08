import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  DEFAULT_LOCALIZATION,
  SUPPORTED_CURRENCIES,
  isValidLocale,
  isValidTimezone,
  type SchoolLocalizationSettings,
} from "@/lib/localization";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

type Context = { params: Promise<{ slug: string }> };

function canManageSettings(role: string): boolean {
  return role === "dev" || role === "director" || role === "admin";
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:settings:get" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { access } = auth;

  // Vérifier l'entitlement pour le module admin
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "admin");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }
  const { data, error } = await access.supabase
    .from("school_settings")
    .select("school_id,timezone,locale,currency_code,currency_symbol,currency_decimals,date_format,time_format,datetime_format,number_format,week_start")
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "parametres_indisponibles" }, { status: 500 });

  const settings: SchoolLocalizationSettings = {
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

  const response = NextResponse.json({ settings });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PUT(request: NextRequest, context: Context) {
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

  // Vérifier l'entitlement pour le module admin
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "admin");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:settings:update" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const value = body as Record<string, unknown>;
  const timezone = typeof value.timezone === "string" ? value.timezone : "";
  const locale = typeof value.locale === "string" ? value.locale : "";
  const currencyCode = typeof value.currency_code === "string" ? value.currency_code : "";
  const dateFormat = typeof value.date_format === "string" ? value.date_format : "";
  const timeFormat = typeof value.time_format === "string" ? value.time_format : "";
  const datetimeFormat = typeof value.datetime_format === "string" ? value.datetime_format : "";
  const numberFormat = typeof value.number_format === "string" ? value.number_format : "";
  const weekStart = typeof value.week_start === "number" ? value.week_start : -1;

  const currency = SUPPORTED_CURRENCIES.find((item) => item.code === currencyCode);
  if (
    !isValidTimezone(timezone) ||
    !isValidLocale(locale) ||
    !currency ||
    !["DD/MM/YYYY", "YYYY-MM-DD", "MM/DD/YYYY"].includes(dateFormat) ||
    !["HH:mm", "HH:mm:ss"].includes(timeFormat) ||
    !["DD/MM/YYYY HH:mm", "YYYY-MM-DD HH:mm", "MM/DD/YYYY HH:mm"].includes(datetimeFormat) ||
    !isValidLocale(numberFormat) ||
    !Number.isInteger(weekStart) ||
    weekStart < 0 ||
    weekStart > 6
  ) {
    return NextResponse.json({ error: "parametres_invalides" }, { status: 400 });
  }

  const payload = {
    school_id: access.school.id,
    timezone,
    locale,
    currency_code: currency.code,
    currency_symbol: currency.symbol,
    currency_decimals: currency.decimals,
    date_format: dateFormat,
    time_format: timeFormat,
    datetime_format: datetimeFormat,
    number_format: numberFormat,
    week_start: weekStart,
  };

  const { data, error } = await access.supabase
    .from("school_settings")
    .upsert(payload)
    .select("school_id,timezone,locale,currency_code,currency_symbol,currency_decimals,date_format,time_format,datetime_format,number_format,week_start")
    .single();
  if (error || !data) {
    return NextResponse.json({ error: "parametres_non_enregistres" }, { status: 500 });
  }

  const settings: SchoolLocalizationSettings = {
    ...payload,
    school_name: access.school.name,
    slug: access.school.slug,
  };
  const response = NextResponse.json({ settings });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
