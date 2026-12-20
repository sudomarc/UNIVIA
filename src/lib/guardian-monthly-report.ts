/**
 * Rapport mensuel de présence du portail parent/tuteur (#578).
 *
 * Calcul purement à partir des pointages réellement enregistrés : aucun
 * cours non pointé n'est compté comme absent. Le mois est clos dans le
 * fuseau scolaire Africa/Conakry (GMT+0), donc les bornes UTC coïncident
 * avec les bornes locales. Aucune visible sans activation serveur et lien
 * parent validé/consenti avec le périmètre `presence`.
 */

import type { NotificationEventInput } from "./notification-events.ts";
import { canGuardianSee, type GuardianLink } from "./guardian-portal.ts";
import { schoolInstant } from "./time.ts";

export const GUARDIAN_MONTHLY_REPORT_EVENT =
  "guardian.monthly_attendance_report";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^(\d{4})-(0[1-9]|1[0-2])-\d{2}$/;
const SCHOOL_SLUG = /^[a-z0-9-]{1,80}$/;

export type MonthlyAttendanceCounts = {
  present_count: number;
  absent_count: number;
  late_count: number;
  total_count: number;
};

export type MonthlyAttendanceRow = {
  statut: string | null;
};

export function isReportMonth(value: string | null | undefined): value is string {
  return typeof value === "string" && MONTH.test(value);
}

/** Mois calendaire précédent, dans le fuseau scolaire. */
export function previousClosedMonth(today: string = schoolInstant().jour): string {
  const match = DAY.exec(today);
  if (!match) throw new Error("date_scolaire_invalide");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = new Date(Date.UTC(year, month - 2, 1));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`;
}

/** Un rapport n'est produit que pour un mois déjà terminé. */
export function isClosedMonth(
  month: string | null | undefined,
  today: string = schoolInstant().jour
): month is string {
  if (!isReportMonth(month) || !DAY.test(today)) return false;
  return month < today.slice(0, 7);
}

/** Bornes UTC [début du mois, début du mois suivant). */
export function monthWindow(month: string): { startAt: string; endAt: string } {
  if (!isReportMonth(month)) throw new Error("mois_invalide");
  const [year, monthNumber] = month.split("-").map(Number);
  const startAt = new Date(Date.UTC(year, monthNumber - 1, 1));
  const endAt = new Date(Date.UTC(year, monthNumber, 1));
  return { startAt: startAt.toISOString(), endAt: endAt.toISOString() };
}

/**
 * Agrège uniquement les statuts enregistrés. Les statuts inconnus sont
 * ignorés : un pointage absent de la base n'invente aucune présence ni
 * absence.
 */
export function countMonthlyAttendance(
  rows: readonly MonthlyAttendanceRow[]
): MonthlyAttendanceCounts {
  const counts: MonthlyAttendanceCounts = {
    present_count: 0,
    absent_count: 0,
    late_count: 0,
    total_count: 0,
  };
  for (const row of rows) {
    if (row.statut === "present") counts.present_count += 1;
    else if (row.statut === "absent") counts.absent_count += 1;
    else if (row.statut === "retard") counts.late_count += 1;
    else continue;
    counts.total_count += 1;
  }
  return counts;
}

/** Clé stable : rejouer la génération du même mois ne crée aucun doublon. */
export function monthlyReportDedupeKey(input: {
  schoolId: string;
  guardianUserId: string;
  studentId: string;
  month: string;
}): string {
  return `guardian-report:${input.month}:${input.schoolId}:${input.guardianUserId}:${input.studentId}`;
}

/**
 * Notification minimaliste : ni nom d'élève ni identifiant dans le
 * payload, seulement la période et un lien interne authentifié.
 */
export function guardianMonthlyReportEvent(input: {
  schoolSlug: string;
  schoolId: string;
  guardianUserId: string;
  studentId: string;
  month: string;
}): NotificationEventInput | null {
  if (!SCHOOL_SLUG.test(input.schoolSlug) || !isReportMonth(input.month)) {
    return null;
  }
  return {
    event_code: GUARDIAN_MONTHLY_REPORT_EVENT,
    dedupe_key: monthlyReportDedupeKey(input),
    payload: {
      reference: `rapport-mensuel:${input.month}`,
      period: input.month,
    },
    action_path: `/${input.schoolSlug}/guardian/monthly-reports?month=${input.month}`,
  };
}

/** Étudiants consultables par un parent pour le périmètre `presence`. */
export function guardianVisiblePresenceStudents(
  links: readonly GuardianLink[],
  schoolId: string,
  enabled: boolean = true
): string[] {
  return links
    .filter((link) =>
      canGuardianSee(
        link,
        { schoolId, studentId: link.student_id, scope: "presence" },
        enabled
      )
    )
    .map((link) => link.student_id);
}
