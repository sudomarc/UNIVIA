import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "finance_read")) {
    return NextResponse.json({ error: "permission_finance_requise" }, { status: 403 });
  }

  const schoolId = access.school.id;
  const [payments, expenses, fees] = await Promise.all([
    access.supabase.from("payments").select("id,montant_gnf,recu_le").eq("school_id", schoolId),
    access.supabase.from("expenses").select("id,montant_gnf,date_depense,categorie,libelle").eq("school_id", schoolId),
    access.supabase.from("fees").select("id,montant_gnf,libelle,annee_scolaire").eq("school_id", schoolId),
  ]);
  if (payments.error || expenses.error || fees.error) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }
  const total = (rows: { montant_gnf: number | string | null }[] | null) =>
    (rows ?? []).reduce((sum, row) => sum + Number(row.montant_gnf ?? 0), 0);
  const response = NextResponse.json({
    school: { id: schoolId, slug: access.school.slug, name: access.school.name },
    totals: {
      collectedGnf: total(payments.data),
      expensesGnf: total(expenses.data),
      feeSchedulesGnf: total(fees.data),
    },
    payments: payments.data ?? [],
    expenses: expenses.data ?? [],
  });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
