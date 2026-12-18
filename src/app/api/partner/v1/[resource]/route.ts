import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  hashPartnerSecret,
  parsePartnerBearer,
  partnerKeyAuthorized,
  partnerReadResource,
  type PartnerKeyRecord,
} from "@/lib/partner-api";

type Context = { params: Promise<{ resource: string }> };

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

/**
 * GET /api/partner/v1/[resource] — lecture partenaire scopée (#435).
 *
 * Authentification par clé machine-à-machine (Bearer, stockée hachée) ;
 * le tenant est dérivé de la clé, jamais d'un paramètre client. Une
 * ressource = un scope, projection liste blanche minimale, lecture
 * seule, limite bornée. Clé révoquée/expirée = 401, scope absent = 403,
 * ressource inconnue = 404. Les webhooks restent dormants désactivés
 * par défaut ; aucun envoi sortant depuis cette route. Repli 503 tant
 * que la migration 20261227000025 n'est pas appliquée.
 */
export async function GET(request: NextRequest, context: Context) {
  const { resource } = await context.params;
  const definition = partnerReadResource(resource);
  if (!definition) {
    return NextResponse.json({ error: "ressource_introuvable" }, { status: 404 });
  }

  const secret = parsePartnerBearer(request.headers.get("authorization"));
  if (!secret) {
    return NextResponse.json({ error: "cle_partenaire_requise" }, { status: 401 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: `partner:${resource}`,
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? "100");
  const limit =
    Number.isInteger(limitParam) && limitParam > 0 ? Math.min(limitParam, 200) : 100;

  try {
    const admin = createSupabaseAdmin();
    const { data: key, error: keyError } = await admin
      .from("partner_api_keys")
      .select("id,school_id,scopes,status,expires_at")
      .eq("key_hash", hashPartnerSecret(secret))
      .maybeSingle();
    if (keyError) {
      const missing = isMissingTable(keyError.code);
      return NextResponse.json(
        { error: missing ? "fonctionnalite_non_deployee" : "api_partenaire_indisponible" },
        { status: missing ? 503 : 500 }
      );
    }
    if (!key) {
      return NextResponse.json({ error: "cle_partenaire_invalide" }, { status: 401 });
    }

    const record: PartnerKeyRecord = {
      school_id: key.school_id as string,
      scopes: (key.scopes ?? []) as string[],
      status: key.status as "active" | "revoked",
      expires_at: (key.expires_at as string | null) ?? null,
    };
    const nowIso = new Date().toISOString();
    if (record.status !== "active" || (record.expires_at && record.expires_at <= nowIso)) {
      return NextResponse.json({ error: "cle_partenaire_invalide" }, { status: 401 });
    }
    if (!partnerKeyAuthorized(record, record.school_id, definition.scope, nowIso)) {
      return NextResponse.json({ error: "scope_non_autorise" }, { status: 403 });
    }

    const { data, error } = await admin
      .from(definition.table)
      .select(definition.columns)
      .eq("school_id", record.school_id)
      .order(definition.orderBy, { ascending: true })
      .limit(limit);
    if (error) {
      const missing = isMissingTable(error.code);
      return NextResponse.json(
        { error: missing ? "fonctionnalite_non_deployee" : "lecture_partenaire_impossible" },
        { status: missing ? 503 : 500 }
      );
    }

    // Trace d'usage best-effort, jamais bloquante.
    await admin
      .from("partner_api_keys")
      .update({ last_used_at: nowIso })
      .eq("id", key.id)
      .then(
        () => undefined,
        () => undefined
      );

    return NextResponse.json({
      resource,
      scope: definition.scope,
      count: (data ?? []).length,
      items: data ?? [],
    });
  } catch {
    return NextResponse.json(
      { error: "configuration_admin_indisponible" },
      { status: 503 }
    );
  }
}
