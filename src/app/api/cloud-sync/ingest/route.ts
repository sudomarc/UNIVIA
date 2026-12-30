import { NextResponse, type NextRequest } from "next/server";
import {
  INGESTION_MAX_BODY_BYTES,
  parseSyncToken,
  validateIngestionPayload,
  verifySyncToken,
  type SyncTokenRecord,
} from "@/lib/cloud-sync-token";
import { applyRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

/**
 * POST /api/cloud-sync/ingest — ingestion de la projection lecture seule
 * d'une école locale (#644).
 *
 * Authentification : jeton de synchronisation propre à l'école
 * (`Authorization: Bearer univia_sync_...`), vérifié par hash salé,
 * lié strictement au `schoolId` du corps, révocable et expirant.
 * La RPC d'ingestion reste réservée à service_role côté serveur ;
 * aucune clé Supabase n'est embarquée côté école et ce jeton ne donne
 * accès à aucune autre API. Le cloud ne renvoie aucune écriture métier.
 */
export async function POST(request: NextRequest) {
  const rateLimit = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "cloud-sync:ingest",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > INGESTION_MAX_BODY_BYTES) {
    return NextResponse.json({ error: "corps_trop_grand" }, { status: 413 });
  }
  const authorization = request.headers.get("authorization") ?? "";
  const presented = authorization.startsWith("Bearer ")
    ? authorization.slice(7)
    : null;
  const parsed = parseSyncToken(presented);
  if (!parsed) {
    return NextResponse.json({ error: "jeton_invalide" }, { status: 401 });
  }
  let body: unknown;
  try {
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > INGESTION_MAX_BODY_BYTES) {
      return NextResponse.json({ error: "corps_trop_grand" }, { status: 413 });
    }
    body = JSON.parse(text) as unknown;
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const validated = validateIngestionPayload(body);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 422 });
  }
  const { schoolId, events, projection } = validated.value;

  try {
    const admin = createSupabaseAdmin();
    const { data: record, error: recordError } = await admin
      .from("univia_school_sync_tokens")
      .select("school_id,token_salt,token_hash,expires_at,revoked_at")
      .eq("token_id", parsed.tokenId)
      .maybeSingle();
    if (recordError) {
      return NextResponse.json({ error: "ingestion_indisponible" }, { status: 503 });
    }
    // Erreur générique : inconnu, révoqué, expiré ou autre école sont
    // indiscernables pour l'appelant.
    if (!verifySyncToken(presented, record as SyncTokenRecord | null, schoolId)) {
      return NextResponse.json({ error: "jeton_invalide" }, { status: 401 });
    }
    const { data, error } = await admin.rpc("univia_ingest_events", {
      p_school_id: schoolId,
      p_events: events,
      p_projection: projection,
    });
    if (error) {
      const message = error.message ?? "";
      if (message.includes("event_school_mismatch")) {
        return NextResponse.json({ error: "evenement_autre_ecole" }, { status: 409 });
      }
      if (message.includes("licence_not_active")) {
        return NextResponse.json({ error: "licence_inactive" }, { status: 403 });
      }
      return NextResponse.json({ error: "ingestion_impossible" }, { status: 502 });
    }
    const accepted =
      data && typeof data === "object" && Array.isArray((data as { accepted?: unknown }).accepted)
        ? ((data as { accepted: unknown[] }).accepted.filter(
            (id): id is string => typeof id === "string"
          ) as string[])
        : null;
    if (!accepted) {
      return NextResponse.json({ error: "ingestion_impossible" }, { status: 502 });
    }
    await admin
      .from("univia_school_sync_tokens")
      .update({ last_used_at: new Date().toISOString() })
      .eq("token_id", parsed.tokenId);
    return NextResponse.json(
      { acceptedEventIds: accepted, schoolId },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "ingestion_indisponible" }, { status: 503 });
  }
}
