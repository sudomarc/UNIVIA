import "server-only";

import { createSupabaseAdmin } from "@/lib/supabase-admin";
import type { SchoolAccess } from "@/lib/school-access";
import {
  computeObligations,
  localDate,
  type CreditRef,
  type FeeRef,
  type ObligationReport,
  type PaymentRef,
  type ScholarshipRef,
  type StudentRef,
} from "@/lib/finance-obligations";
import {
  canRetry,
  dedupePlannedReminders,
  nextRetryAt,
  planAccountantReminders,
  planStudentReminders,
  reconcileReminders,
  type ExistingReminder,
  type PlannedReminder,
  type ReminderChannel,
  type ReminderPlan,
  type ReminderResult,
} from "@/lib/finance-reminder-plan";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type FinanceAlertSettings = {
  student_alerts_enabled: boolean;
  accountant_alerts_enabled: boolean;
  student_channels: ReminderChannel[];
  business_days_only: boolean;
  non_working_weekdays: number[];
  min_days_overdue: number;
};

export const DEFAULT_FINANCE_ALERT_SETTINGS: FinanceAlertSettings = {
  student_alerts_enabled: true,
  accountant_alerts_enabled: true,
  student_channels: ["email"],
  business_days_only: false,
  non_working_weekdays: [0],
  min_days_overdue: 0,
};

export type FinanceContext = {
  access: SchoolAccess;
  timezone: string;
  today: string;
  settings: FinanceAlertSettings;
  report: ObligationReport;
  students: StudentRef[];
};

type DatabaseError = { code?: string | null; message?: string | null } | null;

function isMissingSchema(error: DatabaseError): boolean {
  if (!error) return false;
  if (["42P01", "42703", "PGRST204", "PGRST205"].includes(error.code ?? "")) return true;
  return /does not exist|n'existe pas|column .* does not exist/i.test(error.message ?? "");
}

async function optionalRows<T>(
  query: PromiseLike<{ data: T[] | null; error: DatabaseError }>,
  fallback: T[]
): Promise<T[]> {
  const result = await query;
  if (!result.error) return result.data ?? fallback;
  if (isMissingSchema(result.error)) return fallback;
  throw new Error(result.error.message ?? "finance_query_failed");
}

function normalizeChannels(value: unknown): ReminderChannel[] {
  const allowed: ReminderChannel[] = ["email", "sms", "in_app"];
  if (!Array.isArray(value)) return DEFAULT_FINANCE_ALERT_SETTINGS.student_channels;
  const channels = value.filter(
    (channel): channel is ReminderChannel => typeof channel === "string" && allowed.includes(channel as ReminderChannel)
  );
  // An explicit [] is a deliberate opt-out, not a request for default email.
  return channels;
}

function normalizeWeekdays(value: unknown): number[] {
  if (!Array.isArray(value)) return DEFAULT_FINANCE_ALERT_SETTINGS.non_working_weekdays;
  return value.filter(
    (day): day is number => typeof day === "number" && Number.isInteger(day) && day >= 0 && day <= 6
  );
}

/**
 * Charge les données financières déjà autorisées pour l'école et calcule les
 * obligations. Toutes les lectures utilisent le client porteur de la session
 * de l'appelant : les policies RLS restent la barrière d'isolation tenant.
 */
export async function loadFinanceContext(
  access: SchoolAccess,
  options: { annee_scolaire?: string } = {}
): Promise<FinanceContext> {
  const schoolId = access.school.id;
  if (!UUID.test(schoolId)) throw new Error("finance_invalid_school");

  const settingsResult = await access.supabase
    .from("school_settings")
    .select("timezone")
    .eq("school_id", schoolId)
    .maybeSingle();
  const timezone = settingsResult.data?.timezone ?? "Africa/Conakry";
  const today = localDate(new Date(), timezone);

  const alertSettingsResult = await access.supabase
    .from("finance_alert_settings")
    .select("student_alerts_enabled,accountant_alerts_enabled,student_channels,business_days_only,non_working_weekdays,min_days_overdue")
    .eq("school_id", schoolId)
    .maybeSingle();

  const alertSettings: FinanceAlertSettings = alertSettingsResult.error
    && !isMissingSchema(alertSettingsResult.error)
    ? (() => { throw new Error(alertSettingsResult.error.message ?? "finance_settings_failed"); })()
    : {
        student_alerts_enabled:
          alertSettingsResult.data?.student_alerts_enabled ?? DEFAULT_FINANCE_ALERT_SETTINGS.student_alerts_enabled,
        accountant_alerts_enabled:
          alertSettingsResult.data?.accountant_alerts_enabled ?? DEFAULT_FINANCE_ALERT_SETTINGS.accountant_alerts_enabled,
        student_channels: normalizeChannels(alertSettingsResult.data?.student_channels),
        business_days_only:
          alertSettingsResult.data?.business_days_only ?? DEFAULT_FINANCE_ALERT_SETTINGS.business_days_only,
        non_working_weekdays: normalizeWeekdays(alertSettingsResult.data?.non_working_weekdays),
        min_days_overdue:
          alertSettingsResult.data?.min_days_overdue ?? DEFAULT_FINANCE_ALERT_SETTINGS.min_days_overdue,
      };

  // Caller RLS intentionally hides some student/payment rows from non-accountants.
  // Use a server-only projection after API authorization, always tenant scoped.
  const admin = createSupabaseAdmin();
  const studentsResult = await admin
    .from("students")
    .select("id,nom,prenom,classe_id,email,telephone")
    .eq("school_id", schoolId)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null);
  if (studentsResult.error) throw new Error(studentsResult.error.message ?? "finance_students_failed");

  const feesResult = await admin
    .from("fees")
    .select("id,classe_id,libelle,annee_scolaire,montant_gnf,echeance,status")
    .eq("school_id", schoolId);
  let feesRows: FeeRef[];
  if (feesResult.error && isMissingSchema(feesResult.error)) {
    const legacyFees = await admin
      .from("fees")
      .select("id,classe_id,libelle,annee_scolaire,montant_gnf,echeance")
      .eq("school_id", schoolId);
    if (legacyFees.error) throw new Error(legacyFees.error.message ?? "finance_fees_failed");
    feesRows = (legacyFees.data ?? []).map(
      (row: Record<string, unknown>) => ({ ...row, status: "active" } as FeeRef)
    );
  } else if (feesResult.error) {
    throw new Error(feesResult.error.message ?? "finance_fees_failed");
  } else {
    feesRows = (feesResult.data ?? []) as FeeRef[];
  }

  const paymentsResult = await admin
    .from("payments")
    .select("id,student_id,fee_id,montant_gnf,recu_le,status")
    .eq("school_id", schoolId);
  let paymentsRows: PaymentRef[];
  if (paymentsResult.error && isMissingSchema(paymentsResult.error)) {
    const legacyPayments = await admin
      .from("payments")
      .select("id,student_id,fee_id,montant_gnf,recu_le")
      .eq("school_id", schoolId);
    if (legacyPayments.error) throw new Error(legacyPayments.error.message ?? "finance_payments_failed");
    paymentsRows = (legacyPayments.data ?? []).map(
      (row: Record<string, unknown>) => ({ ...row, status: "validated" } as PaymentRef)
    );
  } else if (paymentsResult.error) {
    throw new Error(paymentsResult.error.message ?? "finance_payments_failed");
  } else {
    paymentsRows = (paymentsResult.data ?? []) as PaymentRef[];
  }

  const students = (studentsResult.data ?? []) as StudentRef[];
  const credits = await optionalRows<CreditRef>(
    admin.from("student_credits")
      .select("id,student_id,amount_gnf,remaining_balance_gnf")
      .eq("school_id", schoolId),
    []
  );
  const scholarships = await optionalRows<ScholarshipRef>(
    admin.from("scholarships")
      .select("id,student_id,fee_id,type,percentage,amount_gnf,status")
      .eq("school_id", schoolId)
      .eq("status", "active"),
    []
  );

  const report = computeObligations(
    { students, fees: feesRows, payments: paymentsRows, credits, scholarships },
    { timeZone: timezone, annee_scolaire: options.annee_scolaire }
  );
  return { access, timezone, today, settings: alertSettings, report, students };
}

export type RunRemindersResult = {
  today: string;
  timezone: string;
  dry_run: boolean;
  blocked_by_business_day: boolean;
  overdue_obligations: number;
  overdue_amount_gnf: number;
  cancelled: number;
  created_student: number;
  created_accountant: number;
  skipped_students: number;
  sent_accountants: number;
  failed_accountants: number;
  duplicate_plans: number;
};

type ReminderRow = ExistingReminder & {
  idempotency_key: string;
  attempts: number;
  next_attempt_at: string | null;
  recipient_user_id: string | null;
  recipient_label: string | null;
  channel: ReminderChannel;
  reason: string;
  metadata?: Record<string, unknown> | null;
};

function recipientContact(students: StudentRef[]): Record<string, { email: string | null; phone: string | null }> {
  const contacts: Record<string, { email: string | null; phone: string | null }> = {};
  for (const student of students) {
    const row = student as StudentRef & { email?: string | null; telephone?: string | null };
    contacts[student.id] = { email: row.email ?? null, phone: row.telephone ?? null };
  }
  return contacts;
}

async function insertReminder(
  admin: ReturnType<typeof createSupabaseAdmin>,
  schoolId: string,
  plan: PlannedReminder,
  result: ReminderResult,
  metadata: Record<string, unknown> = {},
  errorCode: string | null = null
): Promise<{ id: string } | null> {
  const now = new Date().toISOString();
  const { data, error } = await admin
    .from("finance_reminders")
    .upsert(
      {
        school_id: schoolId,
        student_id: plan.student_id,
        fee_id: plan.fee_id,
        recipient_type: plan.recipient_type,
        recipient_user_id: plan.recipient_user_id,
        recipient_label: plan.recipient_label,
        channel: plan.channel,
        reason: plan.reason,
        result,
        attempts: 0,
        amount_gnf: plan.amount_gnf,
        due_date: plan.due_date,
        next_attempt_at: result === "pending" ? now : null,
        error_code: errorCode,
        metadata,
        idempotency_key: plan.idempotency_key,
      },
      { onConflict: "school_id,idempotency_key", ignoreDuplicates: true }
    )
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message ?? "finance_reminder_insert_failed");
  return data;
}

async function sendAccountantNotification(
  access: SchoolAccess,
  plan: PlannedReminder,
  reminderId: string
): Promise<{ notificationId: string | null; error?: string }> {
  if (!plan.recipient_user_id || !UUID.test(plan.recipient_user_id)) {
    return { notificationId: null, error: "destinataire_invalide" };
  }
  const admin = createSupabaseAdmin();
  const { data, error } = await admin.rpc("send_finance_overdue_accountant_notification", {
    p_reminder_id: reminderId,
    p_school_id: access.school.id,
  });
  if (error) return { notificationId: null, error: error.message ?? "envoi_impossible" };

  const result = data as { sent?: boolean; notification_id?: string | null; error_code?: string | null } | null;
  if (result?.sent === true && typeof result.notification_id === "string") {
    return { notificationId: result.notification_id };
  }
  return { notificationId: null, error: result?.error_code ?? "envoi_impossible" };
}

async function retryReminderRow(
  access: SchoolAccess,
  row: ReminderRow,
  now: Date
): Promise<{ result: ReminderResult; errorCode: string | null; notificationId: string | null; persisted?: boolean }> {
  if (!canRetry(row.attempts)) {
    return { result: "failed", errorCode: "tentatives_epuisees", notificationId: null };
  }
  if (row.recipient_type === "accountant" && row.recipient_user_id) {
    const sent = await sendAccountantNotification(
      access,
      {
        recipient_type: "accountant",
        student_id: null,
        fee_id: null,
        recipient_user_id: row.recipient_user_id,
        recipient_label: null,
        channel: "in_app",
        reason: "echeance_depassee",
        due_date: null,
        amount_gnf: 0,
        idempotency_key: row.idempotency_key,
      },
      row.id
    );
    return sent.notificationId
      ? { result: "sent", errorCode: null, notificationId: sent.notificationId, persisted: true }
      : { result: "failed", errorCode: sent.error ?? "envoi_impossible", notificationId: null, persisted: true };
  }
  // Aucun fournisseur d'e-mail/SMS n'est configuré dans ce dépôt : la relance
  // étudiante reste traçable et retentable, sans être déclarée envoyée.
  return {
    result: "failed",
    errorCode: row.channel === "email" ? "fournisseur_email_non_configure" : "fournisseur_sms_non_configure",
    notificationId: null,
  };
}

/**
 * Recalcule les obligations, annule les relances devenues contradictoires et
 * crée les relances manquantes. Aucune écriture ne touche aux accès, aux
 * inscriptions, aux présences, aux résultats ou aux documents.
 */
export async function runFinanceReminders(
  access: SchoolAccess,
  options: { annee_scolaire?: string; dry_run?: boolean } = {}
): Promise<RunRemindersResult> {
  const context = await loadFinanceContext(access, { annee_scolaire: options.annee_scolaire });
  const reconciliationContext = options.annee_scolaire ? await loadFinanceContext(access) : context;
  const schoolId = access.school.id;
  const admin = createSupabaseAdmin();
  const now = new Date();

  const existingResult = await admin
    .from("finance_reminders")
    .select("id,recipient_type,student_id,fee_id,due_date,result,idempotency_key,attempts,next_attempt_at,recipient_user_id,recipient_label,channel,reason,metadata")
    .eq("school_id", schoolId);
  if (existingResult.error && !isMissingSchema(existingResult.error)) {
    throw new Error(existingResult.error.message ?? "finance_reminders_failed");
  }
  const existing = (existingResult.data ?? []) as ReminderRow[];

  const cancellations = reconcileReminders(existing, reconciliationContext.report.obligations);
  let cancelledCount = 0;
  if (!options.dry_run && cancellations.length > 0) {
    for (const cancellation of cancellations) {
      const { data, error } = await admin
        .from("finance_reminders")
        .update({
          result: "cancelled",
          error_code: cancellation.reason,
          next_attempt_at: null,
          updated_at: now.toISOString(),
        })
        .eq("school_id", schoolId)
        .eq("id", cancellation.id)
        .in("result", ["pending", "failed"])
        .select("id")
        .maybeSingle();
      if (error) throw new Error(error.message ?? "finance_cancel_failed");
      if (data) cancelledCount += 1;
    }
  }

  const overdue = context.report.obligations.filter((obligation) => obligation.en_retard && obligation.solde_gnf > 0);
  const overdueAmount = overdue.reduce((total, obligation) => total + obligation.solde_gnf, 0);

  const baseOptions = {
    schoolId,
    today: context.today,
    businessDaysOnly: context.settings.business_days_only,
    nonWorkingWeekdays: context.settings.non_working_weekdays,
    minDaysOverdue: context.settings.min_days_overdue,
  };

  const studentPlan = context.settings.student_alerts_enabled
    ? planStudentReminders(context.report.obligations, {
        ...baseOptions,
        studentContacts: recipientContact(context.students),
        studentChannels: context.settings.student_channels,
      })
    : { reminders: [], skipped: [], blockedByBusinessDay: false };

  let accountantPlan: ReminderPlan = {
    reminders: [],
    skipped: [],
    blockedByBusinessDay: false,
  };
  if (context.settings.accountant_alerts_enabled) {
    const accountantResult = await admin
      .from("school_memberships")
      .select("user_id")
      .eq("school_id", schoolId)
      .eq("status", "active")
      .eq("role", "accountant");
    if (accountantResult.error) throw new Error(accountantResult.error.message ?? "finance_accountants_failed");
    accountantPlan = planAccountantReminders(context.report.obligations, {
      ...baseOptions,
      accountantUserIds: (accountantResult.data ?? [])
        .map((row: { user_id?: string | null }) => row.user_id)
        .filter((id): id is string => typeof id === "string"),
    });
  }

  const blockedByBusinessDay = studentPlan.blockedByBusinessDay || accountantPlan.blockedByBusinessDay;
  const existingKeys = new Set(existing.map((row) => row.idempotency_key));
  const studentDedupe = dedupePlannedReminders(studentPlan.reminders, existingKeys);
  const accountantDedupe = dedupePlannedReminders(accountantPlan.reminders, existingKeys);

  if (options.dry_run) {
    return {
      today: context.today,
      timezone: context.timezone,
      dry_run: true,
      blocked_by_business_day: blockedByBusinessDay,
      overdue_obligations: overdue.length,
      overdue_amount_gnf: overdueAmount,
      cancelled: options.dry_run ? cancellations.length : cancelledCount,
      created_student: studentDedupe.fresh.length,
      created_accountant: accountantDedupe.fresh.length,
      skipped_students: studentPlan.skipped.length,
      sent_accountants: 0,
      failed_accountants: 0,
      duplicate_plans: studentDedupe.duplicates.length + accountantDedupe.duplicates.length,
    };
  }

  let createdStudent = 0;
  for (const plan of studentDedupe.fresh) {
    const inserted = await insertReminder(admin, schoolId, plan, "pending");
    if (inserted) createdStudent += 1;
  }

  let createdAccountant = 0;
  let sentAccountants = 0;
  let failedAccountants = 0;
  for (const plan of accountantDedupe.fresh) {
    const inserted = await insertReminder(admin, schoolId, plan, "pending", {
      period: context.today,
      count: overdue.length,
    });
    if (!inserted) continue;
    createdAccountant += 1;
    const sent = await sendAccountantNotification(access, plan, inserted.id);
    if (sent.notificationId) sentAccountants += 1;
    else failedAccountants += 1;
  }

  return {
    today: context.today,
    timezone: context.timezone,
    dry_run: false,
    blocked_by_business_day: blockedByBusinessDay,
    overdue_obligations: overdue.length,
    overdue_amount_gnf: overdueAmount,
    cancelled: cancelledCount,
    created_student: createdStudent,
    created_accountant: createdAccountant,
    skipped_students: studentPlan.skipped.length,
    sent_accountants: sentAccountants,
    failed_accountants: failedAccountants,
    duplicate_plans: studentDedupe.duplicates.length + accountantDedupe.duplicates.length,
  };
}

export type RetryRemindersResult = {
  retried: number;
  sent: number;
  failed: number;
};

/** Rejoue les relances en attente ou en échec, dans la limite des tentatives. */
export async function retryFinanceReminders(
  access: SchoolAccess,
  options: { ids?: string[]; limit?: number } = {}
): Promise<RetryRemindersResult> {
  const schoolId = access.school.id;
  const admin = createSupabaseAdmin();
  const now = new Date();
  if (options.ids !== undefined && options.ids.length === 0) {
    return { retried: 0, sent: 0, failed: 0 };
  }

  const context = await loadFinanceContext(access);
  const baseOptions = {
    schoolId,
    today: context.today,
    businessDaysOnly: false,
    nonWorkingWeekdays: context.settings.non_working_weekdays,
    minDaysOverdue: context.settings.min_days_overdue,
  };
  const studentPlan = context.settings.student_alerts_enabled
    ? planStudentReminders(context.report.obligations, {
        ...baseOptions,
        studentContacts: recipientContact(context.students),
        studentChannels: context.settings.student_channels,
      })
    : { reminders: [], skipped: [], blockedByBusinessDay: false };
  const accountantResult = context.settings.accountant_alerts_enabled
    ? await admin
        .from("school_memberships")
        .select("user_id")
        .eq("school_id", schoolId)
        .eq("status", "active")
        .eq("role", "accountant")
    : { data: [], error: null };
  if (accountantResult.error) throw new Error(accountantResult.error.message ?? "finance_accountants_failed");
  const accountantPlan = context.settings.accountant_alerts_enabled
    ? planAccountantReminders(context.report.obligations, {
        ...baseOptions,
        accountantUserIds: (accountantResult.data ?? [])
          .map((row: { user_id?: string | null }) => row.user_id)
          .filter((id): id is string => typeof id === "string"),
      })
    : { reminders: [], skipped: [], blockedByBusinessDay: false };
  const businessDayOptions = { ...baseOptions, businessDaysOnly: context.settings.business_days_only };
  const isBusinessDayBlocked =
    (context.settings.student_alerts_enabled &&
      planStudentReminders(context.report.obligations, {
        ...businessDayOptions,
        studentContacts: recipientContact(context.students),
        studentChannels: context.settings.student_channels,
      }).blockedByBusinessDay) ||
    (context.settings.accountant_alerts_enabled &&
      planAccountantReminders(context.report.obligations, {
        ...businessDayOptions,
        accountantUserIds: (accountantResult.data ?? [])
          .map((row: { user_id?: string | null }) => row.user_id)
          .filter((id): id is string => typeof id === "string"),
      }).blockedByBusinessDay);

  const studentKeys = new Set(studentPlan.reminders.map((plan) => plan.idempotency_key));
  const accountantIds = new Set(
    accountantPlan.reminders.map((plan) => plan.recipient_user_id).filter((id): id is string => Boolean(id))
  );

  let query = admin
    .from("finance_reminders")
    .select("id,recipient_type,student_id,fee_id,due_date,result,idempotency_key,attempts,next_attempt_at,recipient_user_id,recipient_label,channel,reason,metadata")
    .eq("school_id", schoolId)
    .in("result", ["pending", "failed"])
    .lt("attempts", 5)
    .or(`next_attempt_at.is.null,next_attempt_at.lte.${now.toISOString()}`)
    .order("created_at", { ascending: true })
    .limit(Math.max(1, Math.min(50, Math.trunc(options.limit ?? 20))));

  const ids = options.ids?.filter((id) => UUID.test(id));
  if (ids !== undefined) {
    if (ids.length === 0) return { retried: 0, sent: 0, failed: 0 };
    query = query.in("id", ids);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message ?? "finance_retry_failed");

  let sent = 0;
  let failed = 0;
  let retried = 0;
  const rows = (data ?? []) as ReminderRow[];
  for (const row of rows) {
    const eligible =
      row.recipient_type === "student"
        ? context.settings.student_alerts_enabled && studentKeys.has(row.idempotency_key)
        : context.settings.accountant_alerts_enabled &&
          Boolean(row.recipient_user_id && accountantIds.has(row.recipient_user_id));

    const wouldBeEligible =
      row.recipient_type === "student"
        ? context.settings.student_alerts_enabled &&
          planStudentReminders(context.report.obligations, {
            ...businessDayOptions,
            studentContacts: recipientContact(context.students),
            studentChannels: context.settings.student_channels,
          }).reminders.some((plan) => plan.idempotency_key === row.idempotency_key)
        : context.settings.accountant_alerts_enabled &&
          Boolean(row.recipient_user_id && (accountantResult.data ?? []).some(
            (member: { user_id?: string | null }) => member.user_id === row.recipient_user_id
          )) &&
          context.report.obligations.some((obligation) => obligation.en_retard && obligation.solde_gnf > 0);

    if (isBusinessDayBlocked && wouldBeEligible) {
      const { error: deferError } = await admin
        .from("finance_reminders")
        .update({
          next_attempt_at: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
          error_code: "jour_non_ouvrable",
          updated_at: now.toISOString(),
        })
        .eq("school_id", schoolId)
        .eq("id", row.id)
        .in("result", ["pending", "failed"]);
      if (deferError) throw new Error(deferError.message ?? "finance_retry_defer_failed");
      continue;
    }

    if (!eligible) {
      const { error: cancelError } = await admin
        .from("finance_reminders")
        .update({
          result: "cancelled",
          next_attempt_at: null,
          error_code: "relance_non_eligible",
          updated_at: now.toISOString(),
        })
        .eq("school_id", schoolId)
        .eq("id", row.id)
        .in("result", ["pending", "failed"]);
      if (cancelError) throw new Error(cancelError.message ?? "finance_retry_cancel_failed");
      continue;
    }

    const outcome = await retryReminderRow(access, row, now);
    retried += 1;
    if (!outcome.persisted) {
      const attempts = row.attempts + 1;
      const { error: updateError } = await admin
        .from("finance_reminders")
        .update({
          result: outcome.result,
          attempts,
          last_attempt_at: now.toISOString(),
          next_attempt_at: outcome.result === "sent" || !canRetry(attempts) ? null : nextRetryAt(attempts, now),
          error_code: outcome.errorCode,
          notification_id: outcome.notificationId,
        })
        .eq("school_id", schoolId)
        .eq("id", row.id)
        .in("result", ["pending", "failed"]);
      if (updateError) throw new Error(updateError.message ?? "finance_retry_update_failed");
    }
    if (outcome.result === "sent") sent += 1;
    else failed += 1;
  }

  return { retried, sent, failed };
}
