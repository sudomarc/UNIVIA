import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess, type SchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  buildObligations,
  overdueAlertDedupeKey,
  overdueStudentAlertDedupeKey,
  overdueThresholdReached,
  todayInTimezone,
  type BuiltObligation,
} from "@/lib/overdue";
import {
  overdueAlertEvent,
  overdueStudentAlertEvent,
} from "@/lib/notification-emit";
import { emitNotificationFromServer } from "@/lib/notification-outbox-server";

/**
 * Échéances dépassées (#316) — comptabilité seule, alertes uniquement.
 * GET  : obligations évaluées dans le fuseau de l'établissement
 *        (à échoir / en retard / partiel / impayé / soldé), échéancier
 *        ET frais hors échéancier. Paiements pending/rejected exclus,
 *        avantages et crédit déduits.
 * POST : alertes dédupliquées par palier pour la comptabilité et pour
 *        chaque étudiant concerné disposant d'un compte lié actif
 *        (payload minimal, lien lecture seule vers son portail).
 *        Outbox #221 in-app uniquement, aucun envoi réel, aucune
 *        sanction ni blocage automatique.
 */

type Context = { params: Promise<{ slug: string }> };

async function authorize(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return { ok: false as const, response: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  }
  if (!roleCanAccess(auth.access.role, "student_finance_read")) {
    return { ok: false as const, response: NextResponse.json({ error: "permission_finance_requise" }, { status: 403 }) };
  }
  return { ok: true as const, access: auth.access };
}

type ObligationRow = BuiltObligation & {
  student_name: string | null;
  class_name: string | null;
};

async function loadObligations(access: SchoolAccess): Promise<{ ok: true; obligations: ObligationRow[]; today: string } | { ok: false }> {
  const schoolId = access.school.id;
  const [settings, installments, fees, students, payments, advantages, credits] = await Promise.all([
    access.supabase.from("school_settings").select("timezone")
      .eq("school_id", schoolId).maybeSingle(),
    access.supabase.from("installments")
      .select("id,student_id,fee_id,amount_gnf,due_date,status")
      .eq("school_id", schoolId)
      .not("student_id", "is", null)
      .order("due_date"),
    access.supabase.from("fees")
      .select("id,classe_id,montant_gnf,echeance")
      .eq("school_id", schoolId),
    access.supabase.from("students")
      .select("id,nom,prenom,classe_id")
      .eq("school_id", schoolId)
      .is("archived_at", null),
    access.supabase.from("payments")
      .select("student_id,fee_id,montant_gnf,validation_status")
      .eq("school_id", schoolId)
      .in("validation_status", ["validated", "legacy"]),
    access.supabase.from("scholarship_applications")
      .select("student_id,fee_id,advantage_amount_gnf")
      .eq("school_id", schoolId),
    access.supabase.from("student_credit_ledger")
      .select("student_id,fee_id,amount_gnf,entry_type")
      .eq("school_id", schoolId)
      .eq("entry_type", "credit_applied"),
  ]);
  if (installments.error || fees.error || students.error || payments.error || advantages.error || credits.error) {
    return { ok: false };
  }

  const timezone = (settings.data?.timezone as string | null) ?? "Africa/Conakry";
  const today = todayInTimezone(timezone);

  const coverage = new Map<string, number>();
  const addCoverage = (rows: readonly Record<string, unknown>[] | null, amountField: string) => {
    for (const row of rows ?? []) {
      const key = `${row.student_id}:${row.fee_id}`;
      coverage.set(key, (coverage.get(key) ?? 0) + Number(row[amountField] ?? 0));
    }
  };
  addCoverage(payments.data as never, "montant_gnf");
  addCoverage(advantages.data as never, "advantage_amount_gnf");
  addCoverage(credits.data as never, "amount_gnf");

  const built = buildObligations({
    installments: (installments.data ?? []).map((row) => ({
      student_id: row.student_id as string,
      fee_id: row.fee_id as string,
      amount_gnf: Number(row.amount_gnf),
      due_date: row.due_date as string,
      status: (row.status as string | null) ?? null,
    })),
    fees: (fees.data ?? []).map((row) => ({
      id: row.id as string,
      classe_id: (row.classe_id as string | null) ?? null,
      montant_gnf: Number(row.montant_gnf),
      echeance: (row.echeance as string | null) ?? null,
    })),
    students: (students.data ?? []).map((row) => ({
      id: row.id as string,
      classe_id: (row.classe_id as string | null) ?? null,
    })),
    coverageByStudentFee: coverage,
    todayIso: today,
  });

  // Noms/classe pour la relance groupée (#589), tenant-scopés.
  const studentById = new Map((students.data ?? []).map((student) => [student.id as string, student]));
  const classIds = [...new Set((students.data ?? []).map((student) => student.classe_id).filter(Boolean))];
  const { data: classes } = classIds.length
    ? await access.supabase.from("classes").select("id,nom").eq("school_id", schoolId).in("id", classIds)
    : { data: [] as { id: string; nom: string }[] };
  const classById = new Map((classes ?? []).map((classe) => [classe.id as string, classe.nom as string]));
  const obligations: ObligationRow[] = built.map((obligation) => {
    const student = studentById.get(obligation.student_id);
    return {
      ...obligation,
      student_name: student ? [student.prenom, student.nom].filter(Boolean).join(" ") || null : null,
      class_name: student?.classe_id ? classById.get(student.classe_id as string) ?? null : null,
    };
  });
  return { ok: true, obligations, today };
}

export async function GET(request: NextRequest, context: Context) {
  const auth = await authorize(request, context);
  if (!auth.ok) return auth.response;
  const result = await loadObligations(auth.access);
  if (!result.ok) return NextResponse.json({ error: "echeances_indisponibles" }, { status: 500 });

  const response = NextResponse.json({
    today: result.today,
    obligations: result.obligations,
    overdue: result.obligations.filter((obligation) => obligation.days_overdue > 0),
  });
  if (auth.access.session) setSessionCookies(response, auth.access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  // Relance groupée (#589) : obligation_keys[] optionnel = sélection
  // explicite ; absent = toutes les échéances en retard (comportement
  // historique). Envoi simulé : outbox uniquement, aucun envoi réel.
  const body = (await request.clone().json().catch(() => ({}))) as {
    obligation_keys?: unknown;
  };
  const selectedKeys = Array.isArray(body.obligation_keys)
    ? new Set(body.obligation_keys.filter((k): k is string => typeof k === "string"))
    : null;
  const auth = await authorize(request, context);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!roleCanAccess(access.role, "finance_write")) {
    return NextResponse.json({ error: "permission_finance_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:overdue-alerts",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const result = await loadObligations(access);
  if (!result.ok) return NextResponse.json({ error: "echeances_indisponibles" }, { status: 500 });

  const overdue = result.obligations.filter(
    (obligation) =>
      obligation.days_overdue > 0 &&
      obligation.remaining_gnf > 0 &&
      obligation.due_date !== null &&
      (!selectedKeys || selectedKeys.has(obligation.key))
  );
  const baseAlert = (obligation: ObligationRow) => ({
    school_id: access.school.id,
    student_id: obligation.student_id,
    fee_id: obligation.fee_id,
    payment_id: null,
    days_overdue: obligation.days_overdue,
    amount_overdue_gnf: obligation.remaining_gnf,
    status: "sent",
    channel: "in_app",
    reason: `Echeance du ${obligation.due_date} depassee de ${obligation.days_overdue} jour(s)`,
    delivery_result: "sent",
    due_date: obligation.due_date as string,
    threshold_days: overdueThresholdReached(obligation.days_overdue) ?? 1,
  });
  const alerts = overdue.map((obligation) => {
    const base = baseAlert(obligation);
    return {
      ...base,
      dedupe_key: overdueAlertDedupeKey({
        studentId: base.student_id,
        feeId: base.fee_id,
        dueDate: base.due_date,
        thresholdDays: base.threshold_days,
      }),
      recipient_role: "accountant",
    };
  });
  // Historique étudiant (#316) : même échéance, destinataire et
  // dédoublonnage distincts de la comptabilité.
  const studentAlerts = overdue.map((obligation) => {
    const base = baseAlert(obligation);
    return {
      ...base,
      dedupe_key: overdueStudentAlertDedupeKey({
        studentId: base.student_id,
        feeId: base.fee_id,
        dueDate: base.due_date,
        thresholdDays: base.threshold_days,
      }),
      recipient_role: "student",
    };
  });

  let inserted = 0;
  const allAlerts = [...alerts, ...studentAlerts];
  if (allAlerts.length > 0) {
    const { data, error } = await access.supabase
      .from("overdue_alerts")
      .upsert(allAlerts, { onConflict: "school_id,dedupe_key", ignoreDuplicates: true })
      .select("id");
    if (error) return NextResponse.json({ error: "generation_alertes_impossible" }, { status: 500 });
    inserted = data?.length ?? 0;
  }

  // Émission outbox (#221) vers chaque comptable actif du tenant,
  // dédupliquée par palier : rejouer ne crée aucun doublon. Jamais
  // bloquant pour la génération des alertes, aucun envoi réel.
  let outboxInserted = 0;
  let outboxErrors = 0;
  if (alerts.length > 0) {
    const { data: accountants } = await access.supabase
      .from("school_memberships")
      .select("user_id")
      .eq("school_id", access.school.id)
      .eq("role", "accountant")
      .eq("status", "active");
    for (const accountant of accountants ?? []) {
      for (const alert of alerts) {
        const emitted = await emitNotificationFromServer({
          schoolId: access.school.id,
          schoolSlug: access.school.slug,
          recipientUserId: accountant.user_id as string,
          event: overdueAlertEvent({
            studentId: alert.student_id,
            feeId: alert.fee_id,
            dueDate: alert.due_date,
            thresholdDays: alert.threshold_days,
            schoolSlug: access.school.slug,
          }),
        });
        if (emitted.ok) outboxInserted += emitted.inserted;
        else outboxErrors += 1;
      }
    }
  }

  // Notification étudiant lecture seule (#316) : uniquement via le lien
  // compte ↔ étudiant actif créé par l'établissement, dans ce tenant,
  // payload minimal. Sans lien (ou migration non appliquée), aucune
  // notification n'est inventée : compté et rapporté.
  let studentOutboxInserted = 0;
  let studentOutboxErrors = 0;
  let studentsWithoutLink = 0;
  if (studentAlerts.length > 0) {
    const studentIds = [...new Set(studentAlerts.map((alert) => alert.student_id))];
    const { data: links, error: linksError } = await access.supabase
      .from("student_account_links")
      .select("student_id,user_id")
      .eq("school_id", access.school.id)
      .eq("status", "active")
      .in("student_id", studentIds);
    if (linksError) {
      studentsWithoutLink = studentIds.length;
    } else {
      const userByStudent = new Map(
        (links ?? []).map((link) => [link.student_id as string, link.user_id as string])
      );
      studentsWithoutLink = studentIds.filter((id) => !userByStudent.has(id)).length;
      for (const alert of studentAlerts) {
        const recipientUserId = userByStudent.get(alert.student_id);
        if (!recipientUserId) continue;
        const emitted = await emitNotificationFromServer({
          schoolId: access.school.id,
          schoolSlug: access.school.slug,
          recipientUserId,
          event: overdueStudentAlertEvent({
            studentId: alert.student_id,
            feeId: alert.fee_id,
            dueDate: alert.due_date,
            thresholdDays: alert.threshold_days,
            schoolSlug: access.school.slug,
          }),
        });
        if (emitted.ok) studentOutboxInserted += emitted.inserted;
        else studentOutboxErrors += 1;
      }
    }
  }

  const response = NextResponse.json({
    simulated: true,
    alerted: alerts.length,
    results: overdue.map((obligation) => ({ key: obligation.key, ok: true })),
    alerts_considered: alerts.length,
    alerts_created: inserted,
    outbox_inserted: outboxInserted,
    outbox_errors: outboxErrors,
    student_alerts_considered: studentAlerts.length,
    student_outbox_inserted: studentOutboxInserted,
    student_outbox_errors: studentOutboxErrors,
    students_without_link: studentsWithoutLink,
    sanctions_applied: 0,
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
