import type { DirectorDashboardSummary } from "@/lib/director-dashboard";

export type ClassDistributionRow = {
  className: string;
  students: number;
};

export type FinancePeriodRow = {
  key: string;
  label: string;
  collected: number;
  expenses: number;
};

export function buildClassDistribution(
  classes: Array<{ id: string; nom: string }>,
  students: Array<{ classe_id: string | null }>
): ClassDistributionRow[] {
  const counts = new Map<string, number>();
  for (const student of students) {
    if (!student.classe_id) continue;
    counts.set(student.classe_id, (counts.get(student.classe_id) ?? 0) + 1);
  }
  return classes
    .map((item) => ({ className: item.nom, students: counts.get(item.id) ?? 0 }))
    .sort((a, b) => b.students - a.students || a.className.localeCompare(b.className, "fr"));
}

function monthKey(value: string): string {
  return /^\d{4}-\d{2}/.test(value) ? value.slice(0, 7) : "";
}

function addAmount(current: number, rawAmount: number | string | null): number {
  const amount = Number(rawAmount ?? 0);
  const next = current + amount;
  if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(next)) {
    throw new RangeError("dashboard_finance_amount_invalid");
  }
  return next;
}

/** Six calendar buckets ending in the month containing asOfDate. */
export function buildFinancePeriodTrend(
  asOfDate: string,
  payments: Array<{ montant_gnf: number | string | null; recu_le: string }>,
  expenses: Array<{ montant_gnf: number | string | null; date_depense: string }>
): FinancePeriodRow[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOfDate)) {
    throw new RangeError("dashboard_finance_date_invalid");
  }
  const parsedDate = new Date(asOfDate + "T00:00:00.000Z");
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== asOfDate) {
    throw new RangeError("dashboard_finance_date_invalid");
  }
  const year = Number(asOfDate.slice(0, 4));
  const month = Number(asOfDate.slice(5, 7));
  if (month < 1 || month > 12) throw new RangeError("dashboard_finance_date_invalid");

  const rows: FinancePeriodRow[] = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(year, month - 1 - offset, 1));
    const key = String(date.getUTCFullYear()) + "-" + String(date.getUTCMonth() + 1).padStart(2, "0");
    rows.push({
      key,
      label: new Intl.DateTimeFormat("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" }).format(date).replace(".", ""),
      collected: 0,
      expenses: 0,
    });
  }
  const byMonth = new Map(rows.map((row) => [row.key, row]));
  for (const payment of payments) {
    const row = byMonth.get(monthKey(payment.recu_le));
    if (row) row.collected = addAmount(row.collected, payment.montant_gnf);
  }
  for (const expense of expenses) {
    const row = byMonth.get(monthKey(expense.date_depense));
    if (row) row.expenses = addAmount(row.expenses, expense.montant_gnf);
  }
  return rows;
}

export type RoleDashboardInsightsProps = {
  role: "admin" | "registrar" | "teacher" | "accountant";
  classDistribution?: ClassDistributionRow[];
  attendance?: DirectorDashboardSummary | null;
  financeTrend?: FinancePeriodRow[];
};
