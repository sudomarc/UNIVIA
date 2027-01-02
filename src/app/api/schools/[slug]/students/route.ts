import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { resolveStudentPhotoUrlServer } from "@/lib/student-photo-url";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";
import { activeAssignedCourseIds } from "@/lib/attendance-agent";
import {
  STUDENT_LIST_ROLES,
  classIdsFromCourses,
  isScopedStudentListRole,
  studentListColumns,
} from "@/lib/roster-scope";

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  // Agent de pointage inclus : l'écran Présences charge le roster de
  // la classe du cours choisi. Son périmètre est scopé plus bas aux
  // classes de ses affectations actives, sans code_qr.
  if (!STUDENT_LIST_ROLES.includes(access.role)) {
    return NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 });
  }
  if (isScopedStudentListRole(access.role) && request.nextUrl.searchParams.get("archived") === "1") {
    return NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 });
  }
  if (access.role === "teacher" && !access.teacherId) {
    return NextResponse.json({ error: "profil_enseignant_non_associe" }, { status: 409 });
  }

  // Vérifier l'entitlement pour le module academic
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:students:list" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const pageValue = Number(params.get("page") ?? 1);
  const perPageValue = Number(params.get("perPage") ?? 25);
  if (!Number.isSafeInteger(pageValue) || pageValue < 1 ||
      !Number.isSafeInteger(perPageValue) || perPageValue < 1) {
    return NextResponse.json({ error: "pagination_invalide" }, { status: 400 });
  }
  const page = pageValue;
  const perPage = Math.min(100, perPageValue);
  const q = (params.get("q") ?? "").trim().slice(0, 80);
  if (q && !/^[\p{L}\p{M}0-9 .'-]+$/u.test(q)) {
    return NextResponse.json({ error: "parametre_invalide" }, { status: 400 });
  }

  // Périmètre scopé : enseignant = classes de ses cours ; agent de
  // pointage = classes des cours de ses affectations actives.
  // Fail-closed : aucune classe dans le périmètre, liste vide.
  let scopedClassIds: string[] | null = null;
  if (access.role === "teacher") {
    const { data: courses, error: coursesError } = await access.supabase
      .from("courses")
      .select("classe_id")
      .eq("school_id", access.school.id)
      .eq("is_demo", access.school.is_demo)
      .eq("teacher_id", access.teacherId!)
      .is("archived_at", null);
    if (coursesError) {
      return NextResponse.json({ error: "perimetre_indisponible" }, { status: 503 });
    }
    scopedClassIds = classIdsFromCourses(courses ?? []);
  } else if (access.role === "attendance_agent") {
    const { data: assignments, error: assignmentsError } = await access.supabase
      .from("attendance_agent_assignments")
      .select("course_id,valid_from,valid_until,revoked_at")
      .eq("school_id", access.school.id)
      .eq("agent_user_id", access.userId)
      .is("revoked_at", null);
    if (assignmentsError) {
      return NextResponse.json({ error: "affectations_indisponibles" }, { status: 503 });
    }
    const assignedCourseIds = activeAssignedCourseIds(assignments ?? [], new Date());
    if (assignedCourseIds.length === 0) {
      scopedClassIds = [];
    } else {
      const { data: courses, error: coursesError } = await access.supabase
        .from("courses")
        .select("classe_id")
        .eq("school_id", access.school.id)
        .eq("is_demo", access.school.is_demo)
        .in("id", assignedCourseIds)
        .is("archived_at", null);
      if (coursesError) {
        return NextResponse.json({ error: "perimetre_indisponible" }, { status: 503 });
      }
      scopedClassIds = classIdsFromCourses(courses ?? []);
    }
  }

  const columns = studentListColumns(access.role);
  let query = access.supabase.from("students")
    .select(columns, { count: "exact" })
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .order("nom")
    .range((page - 1) * perPage, page * perPage - 1);
  if (scopedClassIds !== null) {
    query = query.in(
      "classe_id",
      scopedClassIds.length ? scopedClassIds : ["00000000-0000-0000-0000-000000000000"]
    );
  }
  query = params.get("archived") === "1" ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  if (params.get("classe") && UUID.test(params.get("classe")!)) query = query.eq("classe_id", params.get("classe")!);
  if (q) query = query.or(`nom.ilike.%${q}%,prenom.ilike.%${q}%,matricule.ilike.%${q}%`);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  // Résoudre les URLs de photos côté serveur
  const supabaseAdmin = createSupabaseAdmin();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const studentsWithResolvedPhotos = await Promise.all(
    ((data ?? []) as Array<{ photo_url?: string | null }>).map(async (student) => ({
      ...student,
      photo_url: await resolveStudentPhotoUrlServer(
        student.photo_url ?? null,
        supabaseAdmin,
        access.school.id,
        supabaseUrl
      ),
    }))
  );

  const response = NextResponse.json({ students: studentsWithResolvedPhotos, page, perPage, total: count ?? 0 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) {
    return NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 });
  }

  // Vérifier l'entitlement pour le module academic
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rateLimit = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:students:create" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const nom = text(body.nom, 100) ? body.nom.trim() : "";
  const prenom = body.prenom === undefined || body.prenom === null || body.prenom === "" ? null : text(body.prenom, 100) ? body.prenom.trim() : undefined;
  const classeId = typeof body.classe_id === "string" ? body.classe_id : "";
  // Matricule and QR token are generated atomically by the database trigger.
  // Any legacy client-supplied code_qr value is intentionally ignored.
  const email = body.email === undefined || body.email === null || body.email === "" ? null
    : typeof body.email === "string" && isValidEmailAddress(body.email.trim()) ? body.email.trim().toLowerCase() : undefined;
  const telephone = body.telephone === undefined || body.telephone === null || body.telephone === "" ? null
    : text(body.telephone, 32) ? body.telephone.trim() : undefined;

  if (!nom || !UUID.test(classeId) || prenom === undefined || email === undefined || telephone === undefined) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const { data: classroom, error: classError } = await access.supabase.from("classes")
    .select("id")
    .eq("id", classeId)
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .maybeSingle();
  if (classError || !classroom) return NextResponse.json({ error: "classe_invalide" }, { status: 400 });

  const { data, error } = await access.supabase.from("students").insert({
    school_id: access.school.id,
    nom,
    prenom,
    classe_id: classeId,
    email,
    telephone,
    is_demo: access.school.is_demo,
  }).select("id,nom,prenom,matricule,code_qr,classe_id,email,telephone,photo_url,is_demo,created_at").single();
  if (error) {
    return NextResponse.json({
      error: error.code === "23505" ? "identifiant_duplice" : "creation_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }

  // Résoudre l'URL de photo côté serveur
  if (data) {
    const supabaseAdmin = createSupabaseAdmin();
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    data.photo_url = await resolveStudentPhotoUrlServer(
      data.photo_url ?? null,
      supabaseAdmin,
      access.school.id,
      supabaseUrl
    );
  }

  const response = NextResponse.json({ student: data }, { status: 201 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
