import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  countMonthlyAttendance,
  guardianMonthlyReportEvent,
  isClosedMonth,
  monthWindow,
  monthlyReportDedupeKey,
  previousClosedMonth,
} from "@/lib/guardian-monthly-report";
import { guardianPortalEnabled } from "@/lib/guardian-portal";
import { emitNotificationFromServer } from "@/lib/notification-outbox-server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

type LinkRow = {
  school_id: string;
  student_id: string;
  guardian_user_id: string;
  validated_by: string | null;
  allowed_scopes: readonly string[] | null;
  schools: Array<{ slug: string }> | { slug: string } | null;
};

const LINK_COLUMNS =
  "school_id,student_id,guardian_user_id,validated_by,allowed_scopes,schools!inner(slug)";

function authorizedCron(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const provided = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function missingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

function boundedNumber(value: string | null, fallback: number, max: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(0, parsed));
}

/**
 * POST /api/cron/guardian-monthly-attendance-reports — clôture mensuelle
 * (#578). Génère les snapshots du mois précédent pour les liens parent
 * actifs/validés/consentis du périmètre `presence`, puis journalise une
 * notification idempotente dans l'outbox. Aucun e-mail n'est envoyé.
 *
 * Appel Vercel Cron (Authorization: Bearer CRON_SECRET) ou rejeu manuel
 * protégé avec `?month=YYYY-MM`. Sans `UNIVIA_GUARDIAN_PORTAL_ENABLED=true`
 * ou sans secret configuré, la route refuse toute génération.
 */
export async function POST(request: NextRequest) {
  if (!authorizedCron(request)) {
    return NextResponse.json({ error: "cron_non_autorise" }, { status: 401 });
  }
  if (!guardianPortalEnabled()) {
    return NextResponse.json({ error: "module_dormant_desactive" }, { status: 403 });
  }

  const rl = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "cron:guardian-monthly-report",
  });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const month = params.get("month") ?? previousClosedMonth();
  if (!isClosedMonth(month)) {
    return NextResponse.json({ error: "mois_invalide" }, { status: 400 });
  }

  const offset = boundedNumber(params.get("offset"), 0, 100_000);
  const limit = boundedNumber(params.get("limit"), 200, 500) || 200;
  const { startAt, endAt } = monthWindow(month);

  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch {
    return NextResponse.json({ error: "configuration_serveur_incomplete" }, { status: 503 });
  }

  const { data: links, error: linkError } = await admin
    .from("guardian_links")
    .select(LINK_COLUMNS)
    .eq("status", "active")
    .eq("consent_status", "granted")
    .range(offset, offset + limit - 1);
  if (linkError) {
    return NextResponse.json(
      { error: missingTable(linkError.code) ? "fonctionnalite_non_deployee" : "liens_indisponibles" },
      { status: missingTable(linkError.code) ? 503 : 500 }
    );
  }

  const summary = {
    processed: 0,
    generated: 0,
    duplicates: 0,
    notifications: 0,
    notificationFailures: 0,
    failures: 0,
  };

  for (const row of (links ?? []) as LinkRow[]) {
    const allowedScopes = row.allowed_scopes ?? [];
    const schoolSlug = Array.isArray(row.schools)
      ? row.schools[0]?.slug
      : row.schools?.slug;
    if (!row.validated_by || !allowedScopes.includes("presence") || !schoolSlug) {
      continue;
    }

    summary.processed += 1;
    const { data: attendances, error: attendanceError } = await admin
      .from("attendance")
      .select("statut")
      .eq("school_id", row.school_id)
      .eq("student_id", row.student_id)
      .gte("scanned_at", startAt)
      .lt("scanned_at", endAt);
    if (attendanceError) {
      summary.failures += 1;
      continue;
    }

    const counts = countMonthlyAttendance((attendances ?? []) as Array<{ statut: string | null }>);
    const dedupeKey = monthlyReportDedupeKey({
      schoolId: row.school_id,
      guardianUserId: row.guardian_user_id,
      studentId: row.student_id,
      month,
    });
    const { data: inserted, error: insertError } = await admin
      .from("guardian_monthly_attendance_reports")
      .upsert(
        {
          school_id: row.school_id,
          student_id: row.student_id,
          guardian_user_id: row.guardian_user_id,
          month,
          present_count: counts.present_count,
          absent_count: counts.absent_count,
          late_count: counts.late_count,
          total_count: counts.total_count,
          dedupe_key: dedupeKey,
        },
        { onConflict: "dedupe_key", ignoreDuplicates: true }
      )
      .select("id");
    if (insertError) {
      if (missingTable(insertError.code)) {
        return NextResponse.json({ error: "fonctionnalite_non_deployee" }, { status: 503 });
      }
      summary.failures += 1;
      continue;
    }
    if (inserted && inserted.length > 0) summary.generated += 1;
    else summary.duplicates += 1;

    const event = guardianMonthlyReportEvent({
      schoolId: row.school_id,
      schoolSlug,
      guardianUserId: row.guardian_user_id,
      studentId: row.student_id,
      month,
    });
    if (!event) {
      summary.notificationFailures += 1;
      continue;
    }
    const notification = await emitNotificationFromServer({
      schoolId: row.school_id,
      schoolSlug,
      recipientUserId: row.guardian_user_id,
      event,
    });
    if (!notification.ok) summary.notificationFailures += 1;
    else summary.notifications += notification.inserted;
  }

  return NextResponse.json({
    ok: true,
    month,
    offset,
    limit,
    more: (links?.length ?? 0) === limit,
    ...summary,
  });
}
