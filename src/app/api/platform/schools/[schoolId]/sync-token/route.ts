import { NextResponse, type NextRequest } from "next/server";
import { resolveSignedInAccount } from "@/lib/account-access";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import {
  issueSyncToken,
  SCHOOL_ID_PATTERN,
  SYNC_INGEST_OFFICIAL_URL,
  SYNC_TOKEN_DEFAULT_TTL_DAYS,
  SYNC_TOKEN_MAX_TTL_DAYS,
} from "@/lib/cloud-sync-token";
import { applyRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ schoolId: string }> };

/**
 * Provisionnement du jeton de synchronisation par école (#644).
 * Super Admin plateforme (rôle dev) uniquement, après activation d'une
 * licence valide (registre vérifié par la RPC). Le jeton en clair n'est
 * renvoyé qu'à l'émission ; ensuite seuls des métadonnées sont lisibles.
 * Rotation : POST { rotate: true } révoque les anciens jetons actifs.
 * Révocation : DELETE { tokenId }.
 */
async function requireDeveloper(request: NextRequest) {
  const account = await resolveSignedInAccount(
    requestAccessToken(request) ?? "",
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!account) {
    return { response: NextResponse.json({ error: "session_invalide" }, { status: 401 }) };
  }
  if (account.role !== "dev") {
    return { response: NextResponse.json({ error: "role_dev_requis" }, { status: 403 }) };
  }
  return { account };
}

export async function GET(request: NextRequest, context: Context) {
  const { schoolId } = await context.params;
  if (!SCHOOL_ID_PATTERN.test(schoolId)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }
  const guard = await requireDeveloper(request);
  if ("response" in guard) return guard.response;
  try {
    const admin = createSupabaseAdmin();
    const { data, error } = await admin
      .from("univia_school_sync_tokens")
      .select("token_id,installation_id,created_at,expires_at,last_used_at,revoked_at")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) {
      return NextResponse.json({ error: "jetons_indisponibles" }, { status: 503 });
    }
    const response = NextResponse.json(
      { schoolId, tokens: data ?? [], syncUrl: SYNC_INGEST_OFFICIAL_URL },
      { headers: { "Cache-Control": "private, no-store" } }
    );
    if (guard.account.session) setSessionCookies(response, guard.account.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}

export async function POST(request: NextRequest, context: Context) {
  const { schoolId } = await context.params;
  if (!SCHOOL_ID_PATTERN.test(schoolId)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }
  const guard = await requireDeveloper(request);
  if ("response" in guard) return guard.response;
  const rateLimit = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "platform:sync-token:issue",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }
  let payload: Record<string, unknown> = {};
  try {
    const parsed = (await request.json()) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    payload = {};
  }
  const installationId =
    typeof payload.installationId === "string" &&
    payload.installationId.length >= 1 &&
    payload.installationId.length <= 128
      ? payload.installationId
      : null;
  const ttlDays =
    typeof payload.ttlDays === "number" &&
    Number.isInteger(payload.ttlDays) &&
    payload.ttlDays >= 1 &&
    payload.ttlDays <= SYNC_TOKEN_MAX_TTL_DAYS
      ? payload.ttlDays
      : SYNC_TOKEN_DEFAULT_TTL_DAYS;
  const rotate = payload.rotate === true;
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  const issued = issueSyncToken();
  try {
    const admin = createSupabaseAdmin();
    const { error } = await admin.rpc("univia_issue_school_sync_token", {
      p_school_id: schoolId,
      p_token_id: issued.tokenId,
      p_token_salt: issued.salt,
      p_token_hash: issued.hash,
      p_installation_id: installationId,
      p_created_by: guard.account.user.id,
      p_expires_at: expiresAt,
      p_rotate: rotate,
    });
    if (error) {
      const message = error.message ?? "";
      if (message.includes("licence_registry_missing") || message.includes("licence_not_active")) {
        return NextResponse.json({ error: "licence_inactive" }, { status: 409 });
      }
      return NextResponse.json({ error: "emission_impossible" }, { status: 502 });
    }
    const response = NextResponse.json(
      {
        schoolId,
        tokenId: issued.tokenId,
        // Affichage unique : ce jeton ne sera plus jamais renvoyé.
        token: issued.token,
        expiresAt,
        syncUrl: SYNC_INGEST_OFFICIAL_URL,
        rotated: rotate,
      },
      { status: 201, headers: { "Cache-Control": "private, no-store" } }
    );
    if (guard.account.session) setSessionCookies(response, guard.account.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  const { schoolId } = await context.params;
  if (!SCHOOL_ID_PATTERN.test(schoolId)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }
  const guard = await requireDeveloper(request);
  if ("response" in guard) return guard.response;
  const rateLimit = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "platform:sync-token:revoke",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }
  let tokenId = "";
  try {
    const parsed = (await request.json()) as { tokenId?: unknown };
    tokenId = typeof parsed?.tokenId === "string" ? parsed.tokenId : "";
  } catch {
    tokenId = "";
  }
  if (!/^[a-f0-9]{16}$/.test(tokenId)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }
  try {
    const admin = createSupabaseAdmin();
    const { data, error } = await admin.rpc("univia_revoke_school_sync_token", {
      p_school_id: schoolId,
      p_token_id: tokenId,
      p_actor_id: guard.account.user.id,
    });
    if (error) {
      return NextResponse.json({ error: "revocation_impossible" }, { status: 502 });
    }
    const response = NextResponse.json(
      { schoolId, tokenId, revoked: data === true },
      { headers: { "Cache-Control": "private, no-store" } }
    );
    if (guard.account.session) setSessionCookies(response, guard.account.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}
