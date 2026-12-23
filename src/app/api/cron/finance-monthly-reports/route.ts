import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { emitNotificationFromServer } from "@/lib/notification-outbox-server";
import {
  computeFinanceMonthlyReport,
  financeMonthlyReportDedupeKey,
  financeMonthlyReportEvent,
  isClosedMonth,
  monthWindow,
  previousClosedMonth,
} from "@/lib/finance-monthly-report";
import { assessObligation } from "@/lib/overdue";
import { sumCollectedPayments } from "@/lib/payment-validation";

type SchoolRow = { id: string; slug: string; timezone: string | null; status: string };
type FeeRow = { id: string; student_id: string; montant_gnf: number; due_date: string | null };
type PaymentRow = { student_id: string; fee_id: string; montant_gnf: number | string | null; validation_status?: string | null; recu_le: string | null; provider_reference: string | null; payment_methods: { type: string } | Array<{ type: string }> | null };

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

function asOne<T>(value: T | T[] | null): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

async function computeOverdue(admin: ReturnType<typeof createSupabaseAdmin>, schoolId: string, asOfDate: string) {
  const { data: fees, error: feesError } = await admin
    .from("fees")
    .select("id,student_id,montant_gnf,due_date")
    .eq("school_id", schoolId)
    .not("due_date", "is", null)
    .lte("due_date", asOfDate)
    .limit(5000);
  if (feesError) {
    if (missingTable(feesError.code)) return { overdue: [], missing: true };
    throw feesError;
  }
  const feeRows = (fees ?? []) as FeeRow[];
  if (feeRows.length === 0) return { overdue: [], missing: false };

  const feeIds = feeRows.map((fee) => fee.id);
  const studentIds = [...new Set(feeRows.map((fee) => fee.student_id))];
  const [paymentsRes, advantagesRes, creditsRes] = await Promise.all([
    admin.from("payments").select("student_id,fee_id,montant_gnf,validation_status").eq("school_id", schoolId).in("fee_id", feeIds).limit(10000),
    admin.from("scholarship_applications").select("student_id,fee_id,amount_gnf,created_at").eq("school_id", schoolId).in("student_id", studentIds).limit(10000),
    admin.from("student_fee_credits").select("student_id,fee_id,applied_gnf").eq("school_id", schoolId).in("student_id", studentIds).limit(10000),
  ]);
  const advantages = advantagesRes.error && !missingTable(advantagesRes.error.code) ? (() => { throw advantagesRes.error; })() : (advantagesRes.data ?? []) as Array<{ student_id: string; fee_id: string | null; amount_gnf: number; created_at: string }>;
  const credits = creditsRes.error && !missingTable(creditsRes.error.code) ? (() => { throw creditsRes.error; })() : (creditsRes.data ?? []) as Array<{ student_id: string; fee_id: string | null; applied_gnf: number }>;
  const payments = paymentsRes.error ? (() => { throw paymentsRes.error; })() : (paymentsRes.data ?? []) as Array<{ student_id: string; fee_id: string; montant_gnf: number; validation_status: string | null }>;
  void advantages;

  const overdue = feeRows.map((fee) => {
    const collectedGnf = sumCollectedPayments(payments.filter((p) => p.student_id === fee.student_id && p.fee_id === fee.id) as never);
    const creditAppliedGnf = credits.filter((c) => c.student_id === fee.student_id && (c.fee_id === null || c.fee_id === fee.id)).reduce((sum, c) => sum + (c.applied_gnf ?? 0), 0);
    const assessed = assessObligation({
      dueDate: fee.due_date,
      amountGnf: Number(fee.montant_gnf ?? 0),
      collectedGnf,
      advantageGnf: 0,
      creditAppliedGnf,
    }, asOfDate);
    return { days_overdue: assessed.days_overdue, remaining_gnf: assessed.remaining_gnf };
  }).filter((row) => row.days_overdue > 0 && row.remaining_gnf > 0);

  return { overdue, missing: false };
}

async function listPaymentsForMonth(admin: ReturnType<typeof createSupabaseAdmin>, schoolId: string, startAt: string, endAt: string) {
  const rich = await admin
    .from("payments")
    .select("montant_gnf,validation_status,recu_le,provider_reference,payment_methods(type)")
    .eq("school_id", schoolId)
    .gte("recu_le", startAt)
    .lt("recu_le", endAt)
    .limit(10000);
  if (!rich.error) return (rich.data ?? []) as PaymentRow[];
  const basic = await admin
    .from("payments")
    .select("montant_gnf,validation_status,recu_le")
    .eq("school_id", schoolId)
    .gte("recu_le", startAt)
    .lt("recu_le", endAt)
    .limit(10000);
  if (basic.error) throw basic.error;
  return ((basic.data ?? []) as Array<Record<string, unknown>>).map((row) => ({ ...row, provider_reference: null, payment_methods: null })) as PaymentRow[];
}

export async function POST(request: NextRequest) {
  if (!authorizedCron(request)) {
    return NextResponse.json({ error: "cron_non_autorise" }, { status: 401 });
  }
  const rl = applyRateLimit(request, { max: 5, windowMs: 60_000, keyPrefix: "cron:finance-monthly-report" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const today = new Date().toISOString().slice(0, 10);
  const month = request.nextUrl.searchParams.get("month") ?? previousClosedMonth(today);
  if (!isClosedMonth(month, today)) {
    return NextResponse.json({ error: "mois_invalide" }, { status: 400 });
  }
  const { startAt, endAt } = monthWindow(month);

  let admin;
  try { admin = createSupabaseAdmin(); } catch {
    return NextResponse.json({ error: "configuration_serveur_incomplete" }, { status: 503 });
  }

  const { data: schools, error: schoolError } = await admin
    .from("schools")
    .select("id,slug,timezone,status")
    .eq("status", "active")
    .limit(500);
  if (schoolError) {
    return NextResponse.json({ error: missingTable(schoolError.code) ? "fonctionnalite_non_deployee" : "ecoles_indisponibles" }, { status: missingTable(schoolError.code) ? 503 : 500 });
  }

  const asOf = new Date(new Date(`${endAt}T00:00:00.000Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
  const summary = { processed: 0, generated: 0, duplicates: 0, notifications: 0, notificationFailures: 0, failures: 0 };
  for (const school of (schools ?? []) as SchoolRow[]) {
    summary.processed += 1;
    try {
      const payments = await listPaymentsForMonth(admin, school.id, startAt, endAt);
      const paymentRows = payments.map((row) => ({
        montant_gnf: row.montant_gnf,
        validation_status: (row.validation_status ?? "legacy") as never,
        recu_le: row.recu_le,
        provider_reference: row.provider_reference,
        payment_method_type: asOne(row.payment_methods)?.type ?? null,
      }));

      const overdueFinal = await computeOverdue(admin, school.id, asOf);
      const report = computeFinanceMonthlyReport({ month, payments: paymentRows, overdue: overdueFinal.overdue });
      const dedupeKey = financeMonthlyReportDedupeKey({ schoolId: school.id, month });
      const { data: inserted, error: insertError } = await admin
        .from("finance_monthly_reports")
        .upsert({
          school_id: school.id,
          month,
          collected_count: report.collected_count,
          collected_amount_gnf: report.collected_amount_gnf,
          pending_count: report.pending_count,
          pending_amount_gnf: report.pending_amount_gnf,
          rejected_count: report.rejected_count,
          rejected_amount_gnf: report.rejected_amount_gnf,
          digital_collected_count: report.digital_collected_count,
          digital_collected_amount_gnf: report.digital_collected_amount_gnf,
          digital_reference_count: report.digital_reference_count,
          overdue_count: report.overdue_count,
          overdue_amount_gnf: report.overdue_amount_gnf,
          transaction_count: report.transaction_count,
          dedupe_key: dedupeKey,
        }, { onConflict: "dedupe_key", ignoreDuplicates: true })
        .select("id");
      if (insertError) {
        if (missingTable(insertError.code)) return NextResponse.json({ error: "fonctionnalite_non_deployee" }, { status: 503 });
        throw insertError;
      }
      if (inserted && inserted.length > 0) summary.generated += 1;
      else summary.duplicates += 1;

      const event = financeMonthlyReportEvent({ schoolId: school.id, schoolSlug: school.slug, month });
      if (!event) { summary.notificationFailures += 1; continue; }

      const { data: members } = await admin
        .from("school_memberships")
        .select("user_id")
        .eq("school_id", school.id)
        .eq("status", "active")
        .in("role", ["director", "admin", "accountant"])
        .limit(100);
      for (const member of (members ?? []) as Array<{ user_id: string }>) {
        const notification = await emitNotificationFromServer({
          schoolId: school.id,
          schoolSlug: school.slug,
          recipientUserId: member.user_id,
          event,
        });
        if (!notification.ok) summary.notificationFailures += 1;
        else summary.notifications += notification.inserted;
      }
    } catch {
      summary.failures += 1;
    }
  }

  return NextResponse.json({ ok: true, month, ...summary });
}
