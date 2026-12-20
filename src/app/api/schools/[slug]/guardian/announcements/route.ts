import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase, requestAccessToken } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { canGuardianSee, guardianPortalEnabled, type GuardianLink } from "@/lib/guardian-portal";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ slug: string }> };
function missingTable(code: string | undefined): boolean { return code === "42P01" || code === "PGRST205"; }

export async function GET(request: NextRequest, context: Context) {
  if (!guardianPortalEnabled()) return NextResponse.json({ error: "module_dormant_desactive" }, { status: 403 });
  const { slug } = await context.params;
  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:guardian-announcements" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  const token = requestAccessToken(request);
  if (!token) return NextResponse.json({ error: "session_requise" }, { status: 401 });
  const supabase = createServerSupabase(token);
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return NextResponse.json({ error: "session_invalide" }, { status: 401 });

  const admin = createSupabaseAdmin();
  const { data: school } = await admin.from("schools").select("id,slug").eq("slug", slug).maybeSingle();
  if (!school) return NextResponse.json({ error: "etablissement_introuvable" }, { status: 404 });
  const { data: links, error: linkError } = await supabase.from("guardian_links")
    .select("school_id,student_id,guardian_user_id,status,consent_status,allowed_scopes,validated_by")
    .eq("guardian_user_id", user.id).eq("school_id", school.id);
  if (linkError) return NextResponse.json({ error: missingTable(linkError.code) ? "fonctionnalite_non_deployee" : "lien_indisponible" }, { status: missingTable(linkError.code) ? 503 : 500 });
  const visible = ((links ?? []) as GuardianLink[]).filter((link) => canGuardianSee(link, { schoolId: school.id, studentId: link.student_id, scope: "communications" }, true));
  if (visible.length === 0) return NextResponse.json({ error: "acces_refuse" }, { status: 403 });

  const { data, error } = await admin
    .from("school_announcements")
    .select("id,title,body,audience,published_at,created_at")
    .eq("school_id", school.id).eq("status", "published")
    .order("published_at", { ascending: false }).limit(100);
  if (error) return NextResponse.json({ error: missingTable(error.code) ? "fonctionnalite_non_deployee" : "annonces_indisponibles" }, { status: missingTable(error.code) ? 503 : 500 });
  return NextResponse.json({ announcements: data ?? [] });
}
