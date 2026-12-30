import "server-only";
import type { NextRequest } from "next/server";
import { createServerSupabase, requestAccessToken } from "@/lib/auth";
import { resolvePortalStudent } from "@/lib/student-portal";

/**
 * Résolution serveur de l'étudiant du portail (#203) : session, tenant
 * par slug, lien compte ↔ étudiant actif. Un `student_id` client
 * différent du lien est refusé (403), jamais honoré.
 */
export type PortalContext = {
  userId: string;
  school: { id: string; name: string; slug: string };
  studentId: string;
  supabase: ReturnType<typeof createServerSupabase>;
};

export async function resolvePortalContext(
  request: NextRequest,
  slug: string
): Promise<
  | { ok: true; context: PortalContext }
  | { ok: false; error: string; status: number }
> {
  const token = requestAccessToken(request);
  if (!token) return { ok: false, error: "session_requise", status: 401 };
  const supabase = createServerSupabase(token);
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) {
    return { ok: false, error: "session_invalide", status: 401 };
  }
  const { data: school, error: schoolError } = await supabase
    .from("schools")
    .select("id,name,slug")
    .eq("slug", slug)
    .maybeSingle();
  if (schoolError) {
    return { ok: false, error: "etablissement_indisponible", status: 500 };
  }
  if (!school) {
    return { ok: false, error: "etablissement_introuvable", status: 404 };
  }
  const { data: link, error: linkError } = await supabase
    .from("student_account_links")
    .select("school_id,student_id,user_id,status")
    .eq("school_id", school.id)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();
  if (linkError) {
    const missing = linkError.code === "42P01" || linkError.code === "PGRST205";
    return {
      ok: false,
      error: missing ? "fonctionnalite_non_deployee" : "portail_indisponible",
      status: missing ? 503 : 500,
    };
  }
  const resolved = resolvePortalStudent(
    link,
    request.nextUrl.searchParams.get("student_id")
  );
  if (!resolved.ok) {
    return { ok: false, error: resolved.error, status: resolved.status };
  }
  return {
    ok: true,
    context: {
      userId: user.id,
      school: { id: school.id, name: school.name, slug: school.slug },
      studentId: resolved.studentId,
      supabase,
    },
  };
}
