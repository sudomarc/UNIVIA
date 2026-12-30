import { NextResponse, type NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { configuredRevocationList } from "@/lib/revocation-distribution";

/**
 * GET /api/license/revocation — distribution publique de la liste signée
 * de révocation des licences (#646). Le jeton est public et signé Ed25519 ;
 * aucun secret n'est exposé. Setup Web, shell Windows et serveurs locaux
 * le récupèrent, le vérifient avec la clé publique embarquée, refusent
 * tout rollback et conservent une copie vérifiée pour le hors ligne.
 */
export async function GET(request: NextRequest) {
  const rateLimit = applyRateLimit(request, {
    max: 120,
    windowMs: 60_000,
    keyPrefix: "license:revocation",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }
  const distribution = await configuredRevocationList();
  if (!distribution.ok) {
    return NextResponse.json(
      { error: "revocation_list_unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
  const { list } = distribution;
  const etag = `"univia-rev-${list.sequence}"`;
  if (request.headers.get("if-none-match") === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: { ETag: etag, "Cache-Control": "public, max-age=300" },
    });
  }
  return NextResponse.json(
    {
      token: list.token,
      sequence: list.sequence,
      issuedAt: list.issuedAt,
      expiresAt: list.expiresAt,
    },
    {
      headers: {
        ETag: etag,
        // Court : une révocation publiée doit se propager vite ; les
        // clients revérifient signature et séquence à chaque réception.
        "Cache-Control": "public, max-age=300, stale-while-revalidate=60",
      },
    }
  );
}
