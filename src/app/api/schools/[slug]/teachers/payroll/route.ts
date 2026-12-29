import { type NextRequest } from "next/server";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
} from "@/lib/academic-route-auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { calculateTeacherPayroll, isPayrollMonth } from "@/lib/teacher-payroll";
import { schoolInstant } from "@/lib/time";

type Context = { params: Promise<{ slug: string }> };

/**
 * Paie enseignant du tenant — consommée par TeacherPayrollWorkspace.
 * Direction/Admin/Comptabilité uniquement (finances restreintes par rôle,
 * même périmètre que hr-payroll) ; toutes les requêtes sont bornées au
 * school_id + is_demo résolus côté serveur, jamais au corps de la requête.
 */
const PAYROLL_ROLES = ["director", "admin", "accountant"] as const;

async function authorize(request: NextRequest, slug: string) {
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_write",
    "finance_read",
  ]);
  if (!auth.ok) return auth;
  if (!(PAYROLL_ROLES as readonly string[]).includes(auth.access.role)) {
    return {
      ok: false as const,
      response: tenantJson(auth.access, { error: "role_non_habilite" }, { status: 403 }),
    };
  }
  return auth;
}

function monthBounds(month: string): { monthStart: string; nextMonthStart: string } {
  const monthStart = `${month}-01`;
  const next = new Date(`${monthStart}T00:00:00.000Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { monthStart, nextMonthStart: next.toISOString().slice(0, 10) };
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorize(request, slug);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rateLimit = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "api:tenant-teacher-payroll",
  });
  if (!rateLimit.allowed) {
    return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  }

  const month =
    request.nextUrl.searchParams.get("month") ?? schoolInstant().jour.slice(0, 7);
  if (!isPayrollMonth(month) || month > schoolInstant().jour.slice(0, 7)) {
    return tenantJson(access, { error: "mois_invalide" }, { status: 400 });
  }
  const { monthStart, nextMonthStart } = monthBounds(month);
  const admin = createSupabaseAdmin();

  const { data: finalizedRows, error: finalizedError } = await admin
    .from("teacher_payrolls")
    .select("teacher_id,teacher_name,total_hours,hourly_rate_gnf,salary_gnf,finalized_at")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .eq("month_start", monthStart)
    .order("teacher_name");
  if (finalizedError) {
    return tenantJson(access, { error: "paie_indisponible" }, { status: 500 });
  }
  if (finalizedRows?.length) {
    return tenantJson(access, { month, finalized: true, rows: finalizedRows });
  }

  const [{ data: teachers, error: teachersError }, { data: activities, error: activitiesError }] =
    await Promise.all([
      admin
        .from("teachers")
        .select("id,nom,prenom,hourly_rate_gnf")
        .eq("school_id", access.school.id)
        .eq("is_demo", access.school.is_demo)
        .is("archived_at", null)
        .order("nom"),
      admin
        .from("teacher_activities")
        .select("teacher_id,activity_date,hours,validated,attendance_status")
        .eq("school_id", access.school.id)
        .eq("is_demo", access.school.is_demo)
        .eq("validated", true)
        .gte("activity_date", monthStart)
        .lt("activity_date", nextMonthStart),
    ]);
  if (teachersError || activitiesError) {
    return tenantJson(access, { error: "paie_indisponible" }, { status: 500 });
  }
  const rows = calculateTeacherPayroll(teachers ?? [], activities ?? [], month);
  return tenantJson(access, { month, finalized: false, rows });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorize(request, slug);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rateLimit = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "api:tenant-teacher-payroll-finalize",
  });
  if (!rateLimit.allowed) {
    return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  }

  const body = await readObjectBody(request);
  const month = typeof body?.month === "string" ? body.month : "";
  if (!isPayrollMonth(month) || month >= schoolInstant().jour.slice(0, 7)) {
    return tenantJson(access, { error: "mois_non_clos" }, { status: 400 });
  }
  const { monthStart, nextMonthStart } = monthBounds(month);
  const admin = createSupabaseAdmin();

  const [{ data: teachers, error: teachersError }, { data: activities, error: activitiesError }] =
    await Promise.all([
      admin
        .from("teachers")
        .select("id,nom,prenom,hourly_rate_gnf")
        .eq("school_id", access.school.id)
        .eq("is_demo", access.school.is_demo)
        .is("archived_at", null)
        .order("nom"),
      admin
        .from("teacher_activities")
        .select("teacher_id,activity_date,hours,validated,attendance_status")
        .eq("school_id", access.school.id)
        .eq("is_demo", access.school.is_demo)
        .eq("validated", true)
        .gte("activity_date", monthStart)
        .lt("activity_date", nextMonthStart),
    ]);
  if (teachersError || activitiesError) {
    return tenantJson(access, { error: "paie_indisponible" }, { status: 500 });
  }
  if (!teachers?.length) {
    return tenantJson(access, { error: "aucun_enseignant" }, { status: 409 });
  }

  const rows = calculateTeacherPayroll(teachers, activities ?? [], month);
  const { data, error } = await admin
    .from("teacher_payrolls")
    .insert(
      rows.map((row) => ({
        school_id: access.school.id,
        teacher_id: row.teacher_id,
        teacher_name: row.teacher_name,
        month_start: monthStart,
        total_hours: row.total_hours,
        hourly_rate_gnf: row.hourly_rate_gnf,
        salary_gnf: row.salary_gnf,
        is_demo: access.school.is_demo,
        finalized_by: access.userId,
      }))
    )
    .select("teacher_id,teacher_name,total_hours,hourly_rate_gnf,salary_gnf,finalized_at");
  if (error) {
    const alreadyFinalized = error.code === "23505";
    return tenantJson(
      access,
      { error: alreadyFinalized ? "paie_deja_finalisee" : "finalisation_paie_impossible" },
      { status: alreadyFinalized ? 409 : 500 }
    );
  }
  return tenantJson(access, { month, finalized: true, rows: data ?? [] }, { status: 201 });
}
