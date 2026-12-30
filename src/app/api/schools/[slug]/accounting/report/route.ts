import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { canAccessAccountingWorkspace } from "@/lib/accounting-workspace";
import {
  accountingReportPrintLines,
  buildAccountingReport,
  buildAccountingReportCsv,
  parseAccountingReportFilters,
  type AccountingReportPayment,
  type CategorieDepense,
  type DepenseRow,
} from "@/lib/comptabilite";
import { buildTextPdf } from "@/lib/payment-receipt";

type Context = { params: Promise<{ slug: string }> };

/**
 * GET — rapport comptabilité filtré (#202), comptable du tenant seul.
 * `format=json` (écran), `format=csv` (export), `format=print` (PDF
 * imprimable) partagent les mêmes filtres, lignes et totaux.
 * Filtres : from, to, kind, status, categorie, q.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { access } = auth;
  if (
    !roleCanAccess(access.role, "student_finance_read") ||
    !canAccessAccountingWorkspace(access.role)
  ) {
    return NextResponse.json({ error: "permission_finance_requise" }, { status: 403 });
  }
  const rl = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:report",
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }
  const parsed = parseAccountingReportFilters(request.nextUrl.searchParams);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const format = request.nextUrl.searchParams.get("format") ?? "json";
  if (!["json", "csv", "print"].includes(format)) {
    return NextResponse.json({ error: "format_invalide" }, { status: 400 });
  }
  const filters = parsed.filters;
  const schoolId = access.school.id;

  let paymentsQuery = access.supabase
    .from("payments")
    .select("id,student_id,fee_id,montant_gnf,recu_le,validation_status")
    .eq("school_id", schoolId)
    .order("recu_le", { ascending: false })
    .limit(5000);
  if (filters.from) paymentsQuery = paymentsQuery.gte("recu_le", filters.from);
  if (filters.to) paymentsQuery = paymentsQuery.lte("recu_le", filters.to);
  let expensesQuery = access.supabase
    .from("expenses")
    .select("id,libelle,categorie,montant_gnf,date_depense,cancelled_at")
    .eq("school_id", schoolId)
    .order("date_depense", { ascending: false })
    .limit(5000);
  if (filters.from) expensesQuery = expensesQuery.gte("date_depense", filters.from);
  if (filters.to) expensesQuery = expensesQuery.lte("date_depense", filters.to);

  const [paymentsResult, expensesResult] = await Promise.all([
    paymentsQuery,
    expensesQuery,
  ]);
  // Repli avant migrations #302/annulation : sans les colonnes, tout est
  // historique/non annulé, jamais une erreur bloquante pour le rapport.
  let paymentRows = paymentsResult.data as Record<string, unknown>[] | null;
  if (paymentsResult.error) {
    const fallback = await access.supabase
      .from("payments")
      .select("id,student_id,fee_id,montant_gnf,recu_le")
      .eq("school_id", schoolId)
      .order("recu_le", { ascending: false })
      .limit(5000);
    if (fallback.error) {
      return NextResponse.json({ error: "rapport_indisponible" }, { status: 500 });
    }
    paymentRows = (fallback.data ?? []).map((row) => ({
      ...row,
      validation_status: null,
    }));
  }
  let expenseRows = expensesResult.data as Record<string, unknown>[] | null;
  if (expensesResult.error) {
    const fallback = await access.supabase
      .from("expenses")
      .select("id,libelle,categorie,montant_gnf,date_depense")
      .eq("school_id", schoolId)
      .order("date_depense", { ascending: false })
      .limit(5000);
    if (fallback.error) {
      return NextResponse.json({ error: "rapport_indisponible" }, { status: 500 });
    }
    expenseRows = (fallback.data ?? []).map((row) => ({
      ...row,
      cancelled_at: null,
    }));
  }

  const studentIds = [...new Set((paymentRows ?? []).map((row) => row.student_id as string))];
  const feeIds = [...new Set((paymentRows ?? []).map((row) => row.fee_id as string))];
  const [students, fees] = await Promise.all([
    studentIds.length
      ? access.supabase.from("students").select("id,nom,prenom")
          .eq("school_id", schoolId).in("id", studentIds)
      : Promise.resolve({ data: [], error: null }),
    feeIds.length
      ? access.supabase.from("fees").select("id,libelle,annee_scolaire")
          .eq("school_id", schoolId).in("id", feeIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const studentName = new Map(
    ((students.data ?? []) as { id: string; nom: string; prenom: string | null }[]).map(
      (student) => [student.id, [student.prenom, student.nom].filter(Boolean).join(" ")]
    )
  );
  const feeLabel = new Map(
    ((fees.data ?? []) as { id: string; libelle: string; annee_scolaire: string }[]).map(
      (fee) => [fee.id, `${fee.libelle} · ${fee.annee_scolaire}`]
    )
  );

  const report = buildAccountingReport(
    {
      payments: (paymentRows ?? []).map(
        (row): AccountingReportPayment => ({
          id: row.id as string,
          montant_gnf: Number(row.montant_gnf ?? 0),
          recu_le: row.recu_le as string,
          validation_status:
            (row.validation_status as AccountingReportPayment["validation_status"]) ?? null,
          student_name: studentName.get(row.student_id as string) ?? null,
          fee_label: feeLabel.get(row.fee_id as string) ?? null,
        })
      ),
      expenses: (expenseRows ?? []).map(
        (row): DepenseRow => ({
          id: row.id as string,
          libelle: row.libelle as string,
          categorie: row.categorie as CategorieDepense,
          montant_gnf: Number(row.montant_gnf ?? 0),
          date_depense: row.date_depense as string,
          cancelled_at: (row.cancelled_at as string | null) ?? null,
        })
      ),
    },
    filters
  );

  if (format === "csv") {
    const response = new NextResponse(buildAccountingReportCsv(report), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="comptabilite-rapport.csv"`,
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
    if (access.session) setSessionCookies(response, access.session);
    return response;
  }
  if (format === "print") {
    const pdf = buildTextPdf(
      accountingReportPrintLines({
        schoolName: access.school.name,
        filters,
        report,
        generatedAt: new Date().toISOString(),
      })
    );
    return new Response(Buffer.from(pdf), {
      status: 200,
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="comptabilite-rapport.pdf"`,
        "cache-control": "private, no-store, max-age=0",
      },
    });
  }
  const response = NextResponse.json(
    { filters, rows: report.rows, totaux: report.totaux },
    { headers: { "Cache-Control": "private, no-store, max-age=0" } }
  );
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
