import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ slug: string }> };
type SearchResult = { id: string; kind: "Étudiant" | "Classe" | "Cours" | "Enseignant"; label: string; detail: string; href: string };
const SAFE_QUERY = /^[\p{L}\p{M}\p{N} .-]+$/u;

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) {
    return NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 });
  }
  const moduleAccess = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!moduleAccess.ok) return NextResponse.json({ error: moduleAccess.error }, { status: moduleAccess.status });

  const rateLimit = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:dashboard:global-search" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const query = (request.nextUrl.searchParams.get("q") ?? "").trim();
  if (query.length < 2 || query.length > 80 || !SAFE_QUERY.test(query)) {
    return NextResponse.json({ error: "parametre_invalide" }, { status: 400 });
  }

  const pattern = `%${query}%`;
  const schoolId = access.school.id;
  const isDemo = access.school.is_demo;
  const supabase = access.supabase;
  const [students, classes, courses, teachers] = await Promise.all([
    supabase.from("students").select("id,nom,prenom,matricule")
      .eq("school_id", schoolId).eq("is_demo", isDemo).is("archived_at", null)
      .or(`nom.ilike.${pattern},prenom.ilike.${pattern},matricule.ilike.${pattern}`).order("nom").limit(4),
    supabase.from("classes").select("id,nom")
      .eq("school_id", schoolId).eq("is_demo", isDemo).is("archived_at", null)
      .ilike("nom", pattern).order("nom").limit(4),
    supabase.from("courses").select("id,nom")
      .eq("school_id", schoolId).eq("is_demo", isDemo).is("archived_at", null)
      .ilike("nom", pattern).order("nom").limit(4),
    supabase.from("teachers").select("id,nom,prenom")
      .eq("school_id", schoolId).eq("is_demo", isDemo).is("archived_at", null)
      .or(`nom.ilike.${pattern},prenom.ilike.${pattern}`).order("nom").limit(4),
  ]);
  if (students.error || classes.error || courses.error || teachers.error) {
    return NextResponse.json({ error: "recherche_indisponible" }, { status: 500 });
  }

  const results: SearchResult[] = [];
  for (const item of students.data ?? []) results.push({
    id: item.id, kind: "Étudiant", label: [item.prenom, item.nom].filter(Boolean).join(" "),
    detail: item.matricule ? `Matricule ${item.matricule}` : "Dossier étudiant", href: `/${slug}/qr?eleve=${encodeURIComponent(item.id)}`,
  });
  for (const item of classes.data ?? []) results.push({
    id: item.id, kind: "Classe", label: item.nom, detail: "Structure académique", href: `/${slug}/classes`,
  });
  for (const item of courses.data ?? []) results.push({
    id: item.id, kind: "Cours", label: item.nom, detail: "Cours de l’établissement", href: `/${slug}/classes`,
  });
  for (const item of teachers.data ?? []) results.push({
    id: item.id, kind: "Enseignant", label: [item.prenom, item.nom].filter(Boolean).join(" "),
    detail: "Fiche enseignant", href: `/${slug}/classes`,
  });

  const response = NextResponse.json({ results });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
