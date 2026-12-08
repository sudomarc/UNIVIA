import "server-only";

import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { roleCanAccess, type SchoolRole } from "@/lib/school-permissions";
import { dayWindow } from "@/lib/dashboard";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type DirectorActionItem = {
  count: number;
  title: string;
  subtitle: string;
  href: string;
};

export type DirectorActions = {
  items: DirectorActionItem[];
};

/**
 * Fetch actionable items for the director dashboard "À traiter aujourd'hui" section.
 * Each item only appears if real data exists server-side.
 * No invented numbers — if a source doesn't exist, the line is hidden.
 */
export async function getDirectorActions(
  access: { school: { id: string; is_demo: boolean }; role: SchoolRole },
  date: string
): Promise<DirectorActions> {
  if (!roleCanAccess(access.role, "academic_read")) {
    throw new Error("director_actions_permission_denied");
  }

  const schoolId = access.school.id;
  if (!UUID.test(schoolId)) {
    throw new Error("director_actions_invalid_school");
  }

  const admin = createSupabaseAdmin();
  const { startAt, endAt } = dayWindow(date);
  const items: DirectorActionItem[] = [];

  // 1. Inscriptions à finaliser — applications accepted but not converted
  try {
    const { count: acceptedCount, error: acceptedError } = await admin
      .from("applications")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("status", "accepted")
      .is("converted_student_id", null);

    if (!acceptedError && (acceptedCount ?? 0) > 0) {
      items.push({
        count: acceptedCount!,
        title: "Inscriptions à finaliser",
        subtitle: "Candidatures acceptées en attente de conversion en élèves",
        href: `/${schoolId}/admissions?status=accepted`,
      });
    }
  } catch {
    // Silently ignore — if the table doesn't exist or query fails, don't show the line
  }

  // 2. Absences à justifier — attendance records with statut='absent' and no motif for today
  try {
    const { count: unjustifiedCount, error: unjustifiedError } = await admin
      .from("attendance")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("statut", "absent")
      .is("motif", null)
      .gte("scanned_at", startAt)
      .lt("scanned_at", endAt);

    if (!unjustifiedError && (unjustifiedCount ?? 0) > 0) {
      items.push({
        count: unjustifiedCount!,
        title: "Absences à justifier",
        subtitle: "Absences enregistrées sans motif pour la journée",
        href: `/${schoolId}/attendance?date=${date}&filter=unjustified`,
      });
    }
  } catch {
    // Silently ignore
  }

  // 3. Cartes QR à imprimer — students with QR codes who haven't been printed
  // Since there's no explicit "printed" flag, we count all active students with QR codes
  // In a real scenario, this could be filtered by a printed_at timestamp or similar
  try {
    const { count: qrCount, error: qrError } = await admin
      .from("students")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("is_demo", access.school.is_demo)
      .is("archived_at", null)
      .not("code_qr", "is", null);

    if (!qrError && (qrCount ?? 0) > 0) {
      items.push({
        count: qrCount!,
        title: "Cartes QR à imprimer",
        subtitle: "Élèves actifs avec carte QR générée",
        href: `/${schoolId}/qr-cards`,
      });
    }
  } catch {
    // Silently ignore
  }

  // 4. Soldes à relancer — overdue alerts with status='sent' (not acknowledged/resolved)
  // Only show if finance_read permission exists and overdue_alerts table exists
  if (roleCanAccess(access.role, "finance_read")) {
    try {
      const { count: overdueCount, error: overdueError } = await admin
        .from("overdue_alerts")
        .select("id", { count: "exact", head: true })
        .eq("school_id", schoolId)
        .eq("status", "sent");

      if (!overdueError && (overdueCount ?? 0) > 0) {
        items.push({
          count: overdueCount!,
          title: "Soldes à relancer",
          subtitle: "Alertes d'impayés non acquittées",
          href: `/${schoolId}/accounting?filter=overdue`,
        });
      }
    } catch {
      // Silently ignore — table may not exist
    }
  }

  return { items };
}