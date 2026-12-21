import { NextResponse, type NextRequest } from "next/server";
import { requestAccessToken } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { sumPagedAmounts } from "@/lib/paged-financial-totals";

function missingColumn(error: { code?: string } | null | undefined): boolean {
  return error?.code === "42703" || error?.code === "PGRST204";
}

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "student_finance_read")) {
    return NextResponse.json({ error: "permission_finance_requise" }, { status: 403 });
  }

  const schoolId = access.school.id;
  const cancellationColumn = await access.supabase.from("expenses")
    .select("cancelled_at")
    .eq("school_id", schoolId)
    .limit(1);
  if (cancellationColumn.error && !missingColumn(cancellationColumn.error)) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }
  const canExcludeCancelledExpenses = !cancellationColumn.error;
  const sumSchoolTable = (table: "payments" | "expenses" | "fees") =>
    sumPagedAmounts(async (afterId, pageSize) => {
      let query = access.supabase.from(table)
        .select("id,montant_gnf")
        .eq("school_id", schoolId);
      // #302 : seuls les paiements validés (ou historiques) sont encaissés.
      if (table === "payments") {
        query = query.in("validation_status", ["validated", "legacy"]);
      }
      if (table === "expenses" && canExcludeCancelledExpenses) {
        query = query.is("cancelled_at", null);
      }
      query = query
        .order("id", { ascending: true })
        .limit(pageSize);
      if (afterId) query = query.gt("id", afterId);
      return query;
    });

  const [payments, expenses] = await Promise.all([
    access.supabase.from("payments").select("id,montant_gnf,recu_le,validation_status,validated_at,rejection_reason").eq("school_id", schoolId),
    canExcludeCancelledExpenses
      ? access.supabase.from("expenses").select("id,montant_gnf,date_depense,categorie,libelle,cancelled_at").eq("school_id", schoolId).is("cancelled_at", null)
      : access.supabase.from("expenses").select("id,montant_gnf,date_depense,categorie,libelle").eq("school_id", schoolId),
  ]);
  if (payments.error || expenses.error) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  try {
    const [collected, spent, feeSchedules] = await Promise.all([
      sumSchoolTable("payments"),
      sumSchoolTable("expenses"),
      sumSchoolTable("fees"),
    ]);
    return NextResponse.json({
      school: { id: schoolId, slug: access.school.slug, name: access.school.name },
      totals: {
        collectedGnf: collected.amount,
        expensesGnf: spent.amount,
        feeSchedulesGnf: feeSchedules.amount,
      },
      payments: payments.data ?? [],
      expenses: expenses.data ?? [],
    });
  } catch {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }
}
