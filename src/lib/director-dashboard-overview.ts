import type { DirectorDashboardSummary } from "@/lib/director-dashboard";

export type DirectorApplicationCounts = {
  submitted: number;
  underReview: number;
  additionalDocsRequested: number;
};

export type DirectorRecentActivity = {
  id: string;
  actor_role: string | null;
  action: string;
  entity_table: string;
  entity_id: string | null;
  created_at: string;
};

export type DirectorQuickAction = {
  href: string;
  label: string;
  description: string;
};

export function calculateRecordedAttendanceRate(
  summary: Pick<DirectorDashboardSummary, "rows">
): number | null {
  let present = 0;
  let absent = 0;
  for (const row of summary.rows) {
    present += row.present;
    absent += row.absent;
  }
  const recorded = present + absent;
  return recorded === 0 ? null : Math.round((present / recorded) * 100);
}

export function countApplicationsInProgress(counts: DirectorApplicationCounts): number {
  return counts.submitted + counts.underReview + counts.additionalDocsRequested;
}
