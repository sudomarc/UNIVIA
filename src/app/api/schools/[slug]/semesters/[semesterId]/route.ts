import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Context = { params: Promise<{ slug: string; semesterId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug, semesterId } = await context.params;
  if (!UUID.test(semesterId)) return NextResponse.json({ error: "semestre_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_read")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const { data, error } = await access.supabase.from("semesters")
    .select("id,academic_year_id,number,label,start_date,end_date,exam_start_date,exam_end_date,created_at")
    .eq("id", semesterId).maybeSingle();
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "semestre_introuvable" }, { status: 404 });

  const response = NextResponse.json({ semester: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, semesterId } = await context.params;
  if (!UUID.test(semesterId)) return NextResponse.json({ error: "semestre_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:semesters:patch" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  const body = payload as Record<string, unknown>;

  const { data: current, error: curErr } = await access.supabase.from("semesters")
    .select("id,academic_year_id,number,label,start_date,end_date,exam_start_date,exam_end_date").eq("id", semesterId).maybeSingle();
  if (curErr) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!current) return NextResponse.json({ error: "semestre_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};
  if (body.number !== undefined) {
    const n = Number(body.number);
    if (!Number.isInteger(n) || (n !== 1 && n !== 2)) return NextResponse.json({ error: "numero_invalide" }, { status: 400 });
    changes.number = n;
  }
  if (body.label !== undefined) {
    if (typeof body.label !== "string" || !body.label.trim()) return NextResponse.json({ error: "label_invalide" }, { status: 400 });
    changes.label = body.label.trim();
  }
  for (const f of ["start_date", "end_date"] as const) {
    if (body[f] !== undefined) {
      if (typeof body[f] !== "string" || !body[f]) return NextResponse.json({ error: "date_invalide" }, { status: 400 });
      changes[f] = body[f];
    }
  }
  for (const f of ["exam_start_date", "exam_end_date"] as const) {
    if (body[f] !== undefined) {
      if (body[f] === null || body[f] === "") changes[f] = null;
      else if (typeof body[f] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body[f])) changes[f] = body[f];
      else return NextResponse.json({ error: "date_invalide" }, { status: 400 });
    }
  }
  if (Object.keys(changes).length === 0) return NextResponse.json({ error: "aucune_modification" }, { status: 400 });

  const { data, error } = await access.supabase.from("semesters").update(changes).eq("id", semesterId)
    .select("id,academic_year_id,number,label,start_date,end_date,exam_start_date,exam_end_date,created_at").single();
  if (error) return NextResponse.json({ error: "modification_impossible" }, { status: 500 });

  const response = NextResponse.json({ semester: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, semesterId } = await context.params;
  if (!UUID.test(semesterId)) return NextResponse.json({ error: "semestre_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:semesters:delete" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { count } = await access.supabase.from("academic_periods")
    .select("id", { count: "exact", head: true }).eq("semester_id", semesterId);
  if ((count ?? 0) > 0) return NextResponse.json({ error: "semestre_avec_periodes" }, { status: 409 });

  const { error } = await access.supabase.from("semesters").delete().eq("id", semesterId);
  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  const response = NextResponse.json({ ok: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
