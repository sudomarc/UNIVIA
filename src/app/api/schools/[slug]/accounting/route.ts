import { NextResponse, type NextRequest } from "next/server";
import { requestAccessToken } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { sumPagedAmounts } from "@/lib/paged-financial-totals";
import { COLLECTED_PAYMENTS_FILTER } from "@/lib/accounting-payment-status";

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "student_finance_read")) {
    return NextResponse.json({ error: "permission_finance_requise" }, { status: 403 });
  }

  const schoolId = access.school.id;
  const sumSchoolTable = (table: "payments" | "expenses" | "fees") =>
    sumPagedAmounts(async (afterId, pageSize) => {
      let query = access.supabase.from(table)
        .select("id,montant_gnf")
        .eq("school_id", schoolId)
        .order("id", { ascending: true })
        .limit(pageSize);
      if (afterId) query = query.gt("id", afterId);
      // A payment is collected only once accounting validated it. A pending
      // declaration or a rejected payment never reached the institution and
      // must not appear in any balance (#302).
      if (table === "payments") query = query.or(COLLECTED_PAYMENTS_FILTER);
      return query;
    });

  const [payments, expenses] = await Promise.all([
    // The accounting detail (validated_at, validated_by, rejection_reason) is
    // not returned here: `student_finance_read` also covers director and admin,
    // who may see a school's totals but not another person's validation work
    // nor an internal refusal reason.
    access.supabase.from("payments").select("id,montant_gnf,recu_le,status").eq("school_id", schoolId),
    access.supabase.from("expenses").select("id,montant_gnf,date_depense,categorie,libelle").eq("school_id", schoolId),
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
