import { NextResponse } from "next/server";
import { READ_ONLY_ERROR } from "@/lib/action-requests";

/**
 * Actions parent — lecture seule (décision Patrick, 2026-12-23, #595).
 *
 * Le parent consulte (notes, informations de l'école, paiements en
 * attente, présences) mais ne crée aucune demande depuis le web :
 * justificatif, paiement déclaré, autorisation de sortie et message
 * passent par le guichet, où l'école saisit. Refus explicite 403,
 * y compris si le portail parent dormant (#204/#540) est activé :
 * l'activation ne rouvre que la consultation.
 */
export async function POST() {
  return NextResponse.json({ error: READ_ONLY_ERROR }, { status: 403 });
}
