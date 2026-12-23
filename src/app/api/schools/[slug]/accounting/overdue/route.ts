import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess, type SchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  assessObligation,
  overdueAlertDedupeKey,
  overdueThresholdReached,
  todayInTimezone,
} from "@/lib/overdue";
import { overdueAlertEvent } from "@/lib/notification-emit";
import { emitNotificationFromServer } from "@/lib/notification-outbox-server";

/**
 * Échéances dépassées (#316) — comptabilité seule, alertes uniquement.
 * GET  : obligations d'échéancier évaluées dans le fuseau de
 *        l'établissement (à échoir / en retard / partiel / soldé).
 *        Paiements pending/rejected exclus, avantages et crédit déduits.
 * POST : génère les alertes dédupliquées par palier de retard pour la
 *        comptabilité et les émet dans l'outbox de notifications
 *        (#221, in-app, aucun envoi réel). Aucune sanction ni blocage
 *        automatique.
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

type ObligationRow = {
  key: string;
  student_name: string | null;
  class_name: string | null;
  student_id: string;
  fee_id: string;
  due_date: string;
  amount_gnf: number;
  state: string;
  remaining_gnf: number;
  days_overdue: number;
};

async function loadObligations(access: SchoolAccess): Promise<{ ok: true; obligations: ObligationRow[]; today: string } | { ok: false }> {
  const schoolId = access.school.id;
  const [settings, installments, payments, advantages, credits] = await Promise.all([
    access.supabase.from("school_settings").select("timezone")
      .eq("school_id", schoolId).maybeSingle(),
    access.supabase.from("installments")
      .select("id,student_id,fee_id,amount_gnf,due_date,status")
      .eq("school_id", schoolId)
      .not("student_id", "is", null)
      .order("due_date"),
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
  if (installments.error || payments.error || advantages.error || credits.error) {
    return { ok: false };
  }

  const timezone = (settings.data?.timezone as string | null) ?? "Africa/Conakry";
  const today = todayInTimezone(timezone);

  const sumBy = (
    rows: readonly Record<string, unknown>[] | null,
    amountField: string
  ) => {
    const map = new Map<string, number>();
    for (const row of rows ?? []) {
      const key = `${row.student_id}:${row.fee_id}`;
      map.set(key, (map.get(key) ?? 0) + (row[amountField] as number));
    }
    return map;
  };
  const collected = sumBy(payments.data as never, "montant_gnf");
  const advantage = sumBy(advantages.data as never, "advantage_amount_gnf");
  const credit = sumBy(credits.data as never, "amount_gnf");

  // Couverture répartie sur les versements du même frais, du plus ancien
  // au plus récent : un versement n'est en retard que si la couverture
  // cumulée ne l'atteint pas.
  const coveredSoFar = new Map<string, number>();
  const obligations: ObligationRow[] = [];
  for (const installment of installments.data ?? []) {
    const key = `${installment.student_id}:${installment.fee_id}`;
    const totalCovered =
      (collected.get(key) ?? 0) + (advantage.get(key) ?? 0) + (credit.get(key) ?? 0);
    const alreadyAllocated = coveredSoFar.get(key) ?? 0;
    const coveredHere = Math.max(
      0,
      Math.min(installment.amount_gnf as number, totalCovered - alreadyAllocated)
    );
    coveredSoFar.set(key, alreadyAllocated + (installment.amount_gnf as number));
    const assessment = assessObligation(
      {
        dueDate: installment.due_date as string,
        amountGnf: installment.amount_gnf as number,
        collectedGnf: coveredHere,
      },
      today
    );
    obligations.push({
      key: `${installment.student_id}:${installment.fee_id}:${installment.due_date}`,
      student_name: null,
      class_name: null,
      student_id: installment.student_id as string,
      fee_id: installment.fee_id as string,
      due_date: installment.due_date as string,
      amount_gnf: installment.amount_gnf as number,
      state: assessment.state,
      remaining_gnf: assessment.remaining_gnf,
      days_overdue: assessment.days_overdue,
    });
  }
  // Noms/classe pour la relance groupée (#589), tenant-scopés.
  const studentIds = [...new Set(obligations.map((o) => o.student_id))];
  if (studentIds.length > 0) {
    const { data: students } = await access.supabase
      .from("students")
      .select("id,nom,prenom,classe_id")
      .eq("school_id", schoolId)
      .in("id", studentIds);
    const classIds = [...new Set((students ?? []).map((st) => st.classe_id).filter(Boolean))];
    const { data: classes } = classIds.length
      ? await access.supabase.from("classes").select("id,nom").eq("school_id", schoolId).in("id", classIds)
      : { data: [] as { id: string; nom: string }[] };
    const classById = new Map((classes ?? []).map((c) => [c.id as string, c.nom as string]));
    const studentById = new Map((students ?? []).map((st) => [st.id as string, st]));
    for (const obligation of obligations) {
      const student = studentById.get(obligation.student_id);
      if (student) {
        obligation.student_name = [student.prenom, student.nom].filter(Boolean).join(" ") || null;
        obligation.class_name = student.classe_id ? classById.get(student.classe_id as string) ?? null : null;
      }
    }
  }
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

  const alerts = result.obligations
    .filter(
      (obligation) =>
        obligation.days_overdue > 0 &&
        obligation.remaining_gnf > 0 &&
        (!selectedKeys || selectedKeys.has(obligation.key))
    )
    .map((obligation) => {
      const threshold = overdueThresholdReached(obligation.days_overdue) ?? 1;
      return {
        school_id: access.school.id,
        student_id: obligation.student_id,
        fee_id: obligation.fee_id,
        payment_id: null,
        days_overdue: obligation.days_overdue,
        amount_overdue_gnf: obligation.remaining_gnf,
        status: "sent",
        dedupe_key: overdueAlertDedupeKey({
          studentId: obligation.student_id,
          feeId: obligation.fee_id,
          dueDate: obligation.due_date,
          thresholdDays: threshold,
        }),
        recipient_role: "accountant",
        channel: "in_app",
        reason: `Echeance du ${obligation.due_date} depassee de ${obligation.days_overdue} jour(s)`,
        delivery_result: "sent",
        due_date: obligation.due_date,
        threshold_days: threshold,
      };
    });

  let inserted = 0;
  if (alerts.length > 0) {
    const { data, error } = await access.supabase
      .from("overdue_alerts")
      .upsert(alerts, { onConflict: "school_id,dedupe_key", ignoreDuplicates: true })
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
        const result = await emitNotificationFromServer({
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
        if (result.ok) outboxInserted += result.inserted;
        else outboxErrors += 1;
      }
    }
  }

  const response = NextResponse.json({
    simulated: true,
    alerted: alerts.length,
    results: alerts.map((alert) => ({
      key: `${alert.student_id}:${alert.fee_id}:${alert.due_date}`,
      ok: true,
    })),
    alerts_considered: alerts.length,
    alerts_created: inserted,
    outbox_inserted: outboxInserted,
    outbox_errors: outboxErrors,
    sanctions_applied: 0,
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
