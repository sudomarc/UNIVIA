"use server";

import { createServerSupabase } from "@/lib/auth";

/**
 * Paramètres de localisation résolus pour l'école courante.
 * Utilise la vue `v_school_settings_resolved` côté serveur.
 */
export type SchoolSettings = {
  school_id: string;
  school_name: string;
  slug: string;
  timezone: string;           // IANA tz, ex: "Africa/Conakry"
  locale: string;             // BCP 47, ex: "fr-FR"
  currency_code: string;      // ISO 4217, ex: "GNF"
  currency_symbol: string;    // Ex: "FG"
  currency_decimals: number;  // 0 pour GNF
  date_format: string;        // Ex: "DD/MM/YYYY"
  time_format: string;        // Ex: "HH:mm"
  datetime_format: string;    // Ex: "DD/MM/YYYY HH:mm"
  number_format: string;      // Locale pour Intl.NumberFormat, ex: "fr-FR"
  week_start: number;         // 0=Dimanche, 1=Lundi
};

/**
 * Récupère les paramètres de l'école courante depuis la session.
 * Nécessite une session authentifiée avec membership actif.
 */
export async function getCurrentSchoolSettings(
  accessToken: string
): Promise<SchoolSettings | null> {
  const supabase = createServerSupabase(accessToken);

  // Appel RPC directe pour éviter ambiguity RLS sur la vue
  const { data, error } = await supabase.rpc("get_current_school_settings");

  if (error || !data) {
    console.error("Erreur récupération school_settings:", error);
    return null;
  }

  // Le RPC retourne déjà un objet jsonb → cast direct
  return data as SchoolSettings;
}

/**
 * Formate un montant selon les paramètres de l'école.
 * Utilise Intl.NumberFormat avec la locale de l'école.
 */
export function formatCurrency(
  amountGnf: number,
  settings: Pick<SchoolSettings, "currency_code" | "currency_symbol" | "currency_decimals" | "number_format">
): string {
  try {
    const formatter = new Intl.NumberFormat(settings.number_format, {
      style: "currency",
      currency: settings.currency_code,
      minimumFractionDigits: settings.currency_decimals,
      maximumFractionDigits: settings.currency_decimals,
    });
    return formatter.format(amountGnf);
  } catch {
    // Fallback simple
    return `${settings.currency_symbol} ${amountGnf.toLocaleString(settings.number_format)}`;
  }
}

/**
 * Formate une date selon le format de l'école.
 * Utilise date-fns ou Intl.DateTimeFormat selon dispo.
 */
export function formatDate(
  isoDate: string,
  settings: Pick<SchoolSettings, "date_format" | "locale" | "timezone">
): string {
  try {
    const date = new Date(isoDate);
    if (isNaN(date.getTime())) return "—";

    // Utilise Intl.DateTimeFormat avec la locale
    return new Intl.DateTimeFormat(settings.locale, {
      timeZone: settings.timezone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(date);
  } catch {
    // Fallback DD/MM/YYYY
    const d = new Date(isoDate);
    if (isNaN(d.getTime())) return "—";
    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  }
}

/**
 * Formate une heure selon le format de l'école.
 */
export function formatTime(
  isoDateTime: string,
  settings: Pick<SchoolSettings, "time_format" | "locale" | "timezone">
): string {
  try {
    const date = new Date(isoDateTime);
    if (isNaN(date.getTime())) return "—";

    return new Intl.DateTimeFormat(settings.locale, {
      timeZone: settings.timezone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
  } catch {
    // Fallback HH:mm
    const d = new Date(isoDateTime);
    if (isNaN(d.getTime())) return "—";
    const hour = String(d.getHours()).padStart(2, "0");
    const minute = String(d.getMinutes()).padStart(2, "0");
    return `${hour}:${minute}`;
  }
}

/**
 * Formate date + heure selon le format datetime de l'école.
 */
export function formatDateTime(
  isoDateTime: string,
  settings: Pick<SchoolSettings, "datetime_format" | "locale" | "timezone">
): string {
  try {
    const date = new Date(isoDateTime);
    if (isNaN(date.getTime())) return "—";

    return new Intl.DateTimeFormat(settings.locale, {
      timeZone: settings.timezone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
  } catch {
    // Fallback DD/MM/YYYY HH:mm
    const d = new Date(isoDateTime);
    if (isNaN(d.getTime())) return "—";
    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const year = d.getFullYear();
    const hour = String(d.getHours()).padStart(2, "0");
    const minute = String(d.getMinutes()).padStart(2, "0");
    return `${day}/${month}/${year} ${hour}:${minute}`;
  }
}

/**
 * Formate un nombre selon la locale de l'école (sans devise).
 */
export function formatNumber(
  value: number,
  settings: Pick<SchoolSettings, "number_format">
): string {
  try {
    return new Intl.NumberFormat(settings.number_format).format(value);
  } catch {
    return value.toString();
  }
}

/**
 * Liste des fuseaux horaires IANA supportés (pour UI select).
 * Restreint aux zones africaines + UTC pour simplicité v1.
 */
export const SUPPORTED_TIMEZONES: readonly string[] = [
  "Africa/Conakry",
  "Africa/Dakar",
  "Africa/Abidjan",
  "Africa/Bamako",
  "Africa/Nouakchott",
  "Africa/Ouagadougou",
  "Africa/Niamey",
  "Africa/Lome",
  "Africa/Porto-Novo",
  "UTC",
] as const;

/**
 * Liste des locales supportées (pour UI select).
 */
export const SUPPORTED_LOCALES: readonly string[] = [
  "fr-FR",
  "fr-SN",
  "fr-CI",
  "fr-ML",
  "fr-BF",
  "fr-NE",
  "fr-TG",
  "fr-BJ",
] as const;

/**
 * Liste des devises supportées (pour UI select).
 */
export const SUPPORTED_CURRENCIES: readonly {
  code: string;
  symbol: string;
  decimals: number;
  name: string;
}[] = [
  { code: "GNF", symbol: "FG", decimals: 0, name: "Franc guinéen" },
  { code: "XOF", symbol: "CFA", decimals: 0, name: "Franc CFA BCEAO" },
  { code: "XAF", symbol: "FCFA", decimals: 0, name: "Franc CFA BEAC" },
  { code: "EUR", symbol: "€", decimals: 2, name: "Euro" },
  { code: "USD", symbol: "$", decimals: 2, name: "Dollar US" },
] as const;

/**
 * Valide qu'un fuseau horaire est supporté.
 */
export function isValidTimezone(tz: string): tz is (typeof SUPPORTED_TIMEZONES)[number] {
  return SUPPORTED_TIMEZONES.includes(tz as (typeof SUPPORTED_TIMEZONES)[number]);
}

/**
 * Valide qu'une locale est supportée.
 */
export function isValidLocale(locale: string): locale is (typeof SUPPORTED_LOCALES)[number] {
  return SUPPORTED_LOCALES.includes(locale as (typeof SUPPORTED_LOCALES)[number]);
}

/**
 * Valide qu'une devise est supportée.
 */
export function isValidCurrency(code: string): code is (typeof SUPPORTED_CURRENCIES)[number]["code"] {
  return SUPPORTED_CURRENCIES.some((c) => c.code === code);
}