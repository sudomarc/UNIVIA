import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  guardianLinkPortalEnabled,
  hashGuardianMagicLinkToken,
  isGuardianLinkTokenShape,
  redeemGuardianMagicLink,
  type GuardianMagicLinkRecord,
} from "@/lib/guardian-magic-link";
import { READ_ONLY_ERROR } from "@/lib/action-requests";

/**
 * Consultation parent par lien personnel (#591) — lecture seule.
 *
 * Le parent n'a ni compte ni session : il présente son token (jamais
 * dans l'URL, toujours dans le corps d'un POST) et reçoit UNIQUEMENT
 * les consultations autorisées de SON enfant dans SON établissement.
 *
 * Refus générique « lien_invalide » pour toute cause (inconnu, expiré,
 * révoqué, consentement absent, autre école, autre enfant, portail
 * désactivé) : aucune énumération possible. Aucune écriture : la route
 * ne répond qu'aux lectures et refuse tout le reste.
 */
export async function POST(request: NextRequest) {
  const rl = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "public:guardian-consultation",
  });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "lien_invalide" }, { status: 403 });
  }
  const token = body.token;
  if (!isGuardianLinkTokenShape(token)) {
    return NextResponse.json({ error: "lien_invalide" }, { status: 403 });
  }

  const admin = createSupabaseAdmin();
  const tokenHash = hashGuardianMagicLinkToken(token);
  const { data: rawRecord } = await admin
    .from("guardian_magic_links")
    .select(
      "id,school_id,student_id,token_hash,status,allowed_scopes,consent_status,validated_by,expires_at,revoked_at"
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();
  const record = (rawRecord ?? null) as GuardianMagicLinkRecord | null;
  if (!record) {
    return NextResponse.json({ error: "lien_invalide" }, { status: 403 });
  }

  const { data: schoolRow } = await admin
    .from("schools")
    .select("id,name,slug,guardian_link_portal_enabled")
    .eq("id", record.school_id)
    .maybeSingle();

  const decision = redeemGuardianMagicLink(
    record,
    {
      presentedTokenHash: tokenHash,
      schoolId: schoolRow?.id ?? "—",
      studentId: record.student_id,
    },
    {
      portalEnabled: guardianLinkPortalEnabled(
        process.env,
        schoolRow?.guardian_link_portal_enabled ?? false
      ),
    }
  );
  if (!decision.ok || !schoolRow) {
    // Motif précis réservé aux journaux ; le parent reçoit un refus générique.
    return NextResponse.json({ error: "lien_invalide" }, { status: 403 });
  }

  const studentId = record.student_id;
  const { data: student } = await admin
    .from("students")
    .select("id,nom,prenom,matricule")
    .eq("id", studentId)
    .eq("school_id", schoolRow.id)
    .maybeSingle();
  if (!student) {
    return NextResponse.json({ error: "lien_invalide" }, { status: 403 });
  }

  const scopes = new Set<string>(record.allowed_scopes ?? []);

  const attendance = scopes.has("presence")
    ? (
        await admin
          .from("attendance")
          .select("id,student_id,course_id,scanned_at,statut,source")
          .eq("school_id", schoolRow.id)
          .eq("student_id", studentId)
          .order("scanned_at", { ascending: false })
          .limit(60)
      ).data ?? []
    : [];

  const results = scopes.has("results_published")
    ? (
        await admin
          .from("student_results")
          .select("id,student_id,average,credits_earned,decision,published_at")
          .eq("school_id", schoolRow.id)
          .eq("student_id", studentId)
          .eq("status", "published")
          .order("published_at", { ascending: false })
          .limit(20)
      ).data ?? []
    : [];

  return NextResponse.json(
    {
      consultation: {
        read_only: true,
        school: { name: schoolRow.name, slug: schoolRow.slug },
        student,
        allowed_scopes: record.allowed_scopes ?? [],
        expires_at: record.expires_at,
        attendance,
        results,
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

/**
 * Aucune écriture parent par lien (#591, lecture seule stricte) : toute
 * autre méthode est refusée, y compris une prétendue « action ».
 */
export async function GET() {
  return NextResponse.json(
    { error: READ_ONLY_ERROR, read_only: true },
    { status: 403 }
  );
}

export async function PUT() {
  return NextResponse.json(
    { error: READ_ONLY_ERROR, read_only: true },
    { status: 403 }
  );
}

export async function PATCH() {
  return NextResponse.json(
    { error: READ_ONLY_ERROR, read_only: true },
    { status: 403 }
  );
}

export async function DELETE() {
  return NextResponse.json(
    { error: READ_ONLY_ERROR, read_only: true },
    { status: 403 }
  );
}
