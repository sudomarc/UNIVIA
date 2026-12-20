import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase, requestAccessToken } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { guardianPortalEnabled, guardianVisibleStudents, type GuardianLink } from "@/lib/guardian-portal";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ slug: string }> };

function missingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

export async function GET(request: NextRequest, context: Context) {
  if (!guardianPortalEnabled()) {
    return NextResponse.json({ error: "module_dormant_desactive" }, { status: 403 });
  }
  const { slug } = await context.params;
  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:guardian-overview" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const token = requestAccessToken(request);
  if (!token) return NextResponse.json({ error: "session_requise" }, { status: 401 });
  const supabase = createServerSupabase(token);
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return NextResponse.json({ error: "session_invalide" }, { status: 401 });

  const admin = createSupabaseAdmin();
  const { data: school, error: schoolError } = await admin.from("schools").select("id,name,slug").eq("slug", slug).maybeSingle();
  if (schoolError || !school) return NextResponse.json({ error: "etablissement_introuvable" }, { status: 404 });

  const { data: links, error: linkError } = await supabase
    .from("guardian_links")
    .select("school_id,student_id,guardian_user_id,status,consent_status,allowed_scopes,validated_by,relationship")
    .eq("guardian_user_id", user.id)
    .eq("school_id", school.id);
  if (linkError) {
    return NextResponse.json({ error: missingTable(linkError.code) ? "fonctionnalite_non_deployee" : "lien_indisponible" }, { status: missingTable(linkError.code) ? 503 : 500 });
  }

  const rows = (links ?? []) as (GuardianLink & { relationship?: string | null })[];
  const studentIds = guardianVisibleStudents(rows, school.id, true);
  if (studentIds.length === 0) return NextResponse.json({ error: "acces_refuse" }, { status: 403 });

  const { data: students } = await admin
    .from("students")
    .select("id,nom,prenom,matricule")
    .eq("school_id", school.id)
    .in("id", studentIds);

  return NextResponse.json({
    school: { id: school.id, name: school.name, slug: school.slug },
    students: (students ?? []).map((student) => {
      const link = rows.find((row) => row.student_id === student.id);
      return { ...student, allowed_scopes: link?.allowed_scopes ?? [], relationship: link?.relationship ?? null };
    }),
  });
}
