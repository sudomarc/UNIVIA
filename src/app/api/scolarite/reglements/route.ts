import { NextResponse, type NextRequest } from "next/server";
import {
  REFRESH_COOKIE,
  requestAccessToken,
  createServerSupabase,
  requireAdmin,
  setSessionCookies,
} from "@/lib/auth";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  const auth = await requireAdmin(accessToken, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const params = request.nextUrl.searchParams;
  const studentId = params.get("student_id") ?? "";
  const feeId = params.get("fee_id");
  if (!UUID.test(studentId) || (feeId && !UUID.test(feeId))) {
    return NextResponse.json({ error: "parametres_invalides" }, { status: 400 });
  }

  const supabase = createServerSupabase(auth.session?.access_token ?? accessToken);
  const { data: student, error: studentError } = await supabase
    .from("students")
    .select("id,classe_id")
    .eq("id", studentId)
    .is("archived_at", null)
    .maybeSingle();
  if (studentError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!student) return NextResponse.json({ error: "eleve_introuvable" }, { status: 404 });

  let query = supabase
    .from("payments")
    .select("id,student_id,fee_id,montant_gnf,recu_le,note")
    .eq("student_id", studentId)
    .order("recu_le", { ascending: false })
    .limit(100);
  if (feeId) query = query.eq("fee_id", feeId);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ reglements: data ?? [] });
  if (auth.session) setSessionCookies(response, auth.session);
  return response;
}
