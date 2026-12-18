import { type NextRequest } from "next/server";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  validateAlumniTransition,
  validateCareerActivation,
} from "@/lib/career-alumni";

type Context = { params: Promise<{ slug: string }> };

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

/**
 * GET /api/schools/[slug]/career — réglage (désactivé par défaut),
 * stages, mémoires et alumni du tenant (#442). Coordonnées alumni
 * jamais listées. Repli 503 avant migration 20261227000032.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_read",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  try {
    const admin = createSupabaseAdmin();
    const [settings, internships, theses, alumni] = await Promise.all([
      admin
        .from("career_settings")
        .select("school_id,enabled,validated_need_reference")
        .eq("school_id", access.school.id)
        .maybeSingle(),
      admin
        .from("internships")
        .select("id,student_id,partner_id,status,starts_on,ends_on")
        .eq("school_id", access.school.id)
        .order("created_at", { ascending: false })
        .limit(500),
      admin
        .from("thesis_projects")
        .select("id,student_id,title,status,defended_on")
        .eq("school_id", access.school.id)
        .order("created_at", { ascending: false })
        .limit(500),
      admin
        .from("alumni_profiles")
        .select("id,student_id,graduation_reference,data_quality,communications_consent")
        .eq("school_id", access.school.id)
        .order("created_at", { ascending: false })
        .limit(500),
    ]);
    const error =
      settings.error ?? internships.error ?? theses.error ?? alumni.error;
    if (error) {
      const missing = isMissingTable(error.code);
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "carriere_indisponible" },
        { status: missing ? 503 : 500 }
      );
    }
    const enabled = settings.data?.enabled ?? false;
    return tenantJson(access, {
      settings: settings.data ?? {
        school_id: access.school.id,
        enabled: false,
        validated_need_reference: null,
      },
      internships: enabled ? (internships.data ?? []) : [],
      theses: enabled ? (theses.data ?? []) : [],
      alumni: enabled ? (alumni.data ?? []) : [],
    });
  } catch {
    return tenantJson(access, { error: "carriere_indisponible" }, { status: 500 });
  }
}

/**
 * POST — réglage, partenaire, stage (brouillon), mémoire (proposition),
 * passage alumni sur diplôme référencé, consentement alumni.
 * Aucun partenariat, jury ou statistique inventés.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_write",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!["director", "admin", "registrar"].includes(access.role)) {
    return tenantJson(access, { error: "role_non_habilite" }, { status: 403 });
  }

  const rl = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:career",
  });
  if (!rl.allowed) {
    return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  }

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  try {
    const admin = createSupabaseAdmin();

    if (body.kind === "settings") {
      if (!["director", "admin"].includes(access.role)) {
        return tenantJson(access, { error: "direction_uniquement" }, { status: 403 });
      }
      const enabled = body.enabled === true;
      const reference =
        typeof body.validated_need_reference === "string"
          ? body.validated_need_reference
          : null;
      const validated = validateCareerActivation({
        enabled,
        validated_need_reference: reference,
      });
      if (!validated.ok) {
        return tenantJson(access, { error: validated.error }, { status: 400 });
      }
      const { data, error } = await admin
        .from("career_settings")
        .upsert(
          {
            school_id: access.school.id,
            enabled,
            validated_need_reference: reference,
            updated_by: access.userId,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "school_id" }
        )
        .select("school_id,enabled,validated_need_reference")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "reglage_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      return tenantJson(access, { settings: data });
    }

    // Les créations exigent un étudiant du tenant.
    const studentId = typeof body.student_id === "string" ? body.student_id : "";
    const needsStudent = ["internship", "thesis", "alumni"].includes(
      String(body.kind)
    );
    if (needsStudent) {
      if (!UUID_PATTERN.test(studentId)) {
        return tenantJson(access, { error: "etudiant_invalide" }, { status: 400 });
      }
      const { data: student, error: studentError } = await admin
        .from("students")
        .select("id")
        .eq("id", studentId)
        .eq("school_id", access.school.id)
        .maybeSingle();
      if (studentError) {
        return tenantJson(access, { error: "carriere_indisponible" }, { status: 500 });
      }
      if (!student) {
        return tenantJson(access, { error: "etudiant_hors_etablissement" }, { status: 403 });
      }
    }

    if (body.kind === "partner") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (name.length < 1 || name.length > 300) {
        return tenantJson(access, { error: "partenaire_invalide" }, { status: 400 });
      }
      const { data, error } = await admin
        .from("career_partners")
        .insert({
          school_id: access.school.id,
          name,
          agreement_reference:
            typeof body.agreement_reference === "string"
              ? body.agreement_reference
              : null,
        })
        .select("id,name,agreement_reference")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "creation_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      return tenantJson(access, { partner: data }, { status: 201 });
    }

    if (body.kind === "internship") {
      const { data, error } = await admin
        .from("internships")
        .insert({
          school_id: access.school.id,
          student_id: studentId,
          status: "draft",
          created_by: access.userId,
        })
        .select("id,student_id,status")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "creation_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      await admin.from("career_events").insert({
        school_id: access.school.id,
        event_type: "internship_status_changed",
        internship_id: data.id,
        actor_user_id: access.userId,
        detail: "brouillon cree",
      });
      return tenantJson(access, { internship: data }, { status: 201 });
    }

    if (body.kind === "thesis") {
      const title = typeof body.title === "string" ? body.title.trim() : "";
      if (title.length < 3 || title.length > 500) {
        return tenantJson(access, { error: "titre_invalide" }, { status: 400 });
      }
      const { data, error } = await admin
        .from("thesis_projects")
        .insert({
          school_id: access.school.id,
          student_id: studentId,
          title,
          status: "proposed",
          created_by: access.userId,
        })
        .select("id,student_id,title,status")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "creation_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      await admin.from("career_events").insert({
        school_id: access.school.id,
        event_type: "thesis_status_changed",
        thesis_id: data.id,
        actor_user_id: access.userId,
        detail: "proposition creee",
      });
      return tenantJson(access, { thesis: data }, { status: 201 });
    }

    if (body.kind === "alumni") {
      const graduationReference =
        typeof body.graduation_reference === "string"
          ? body.graduation_reference
          : null;
      const validated = validateAlumniTransition({
        student_id: studentId,
        graduation_reference: graduationReference,
        communications_consent: false,
        professional_email: null,
      });
      if (!validated.ok) {
        return tenantJson(access, { error: validated.error }, { status: 400 });
      }
      const { data, error } = await admin
        .from("alumni_profiles")
        .insert({
          school_id: access.school.id,
          student_id: studentId,
          graduation_reference: graduationReference,
          communications_consent: false,
          created_by: access.userId,
        })
        .select("id,student_id,graduation_reference,communications_consent")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        const duplicate = error.code === "23505";
        return tenantJson(
          access,
          {
            error: missing
              ? "fonctionnalite_non_deployee"
              : duplicate
                ? "alumni_existant"
                : "creation_impossible",
          },
          { status: missing ? 503 : duplicate ? 409 : 500 }
        );
      }
      await admin.from("career_events").insert({
        school_id: access.school.id,
        event_type: "alumni_created",
        alumni_id: data.id,
        actor_user_id: access.userId,
        detail: "passage alumni, dossier etudiant conserve",
      });
      return tenantJson(access, { alumni: data }, { status: 201 });
    }

    if (body.kind === "consent") {
      const alumniId = typeof body.alumni_id === "string" ? body.alumni_id : "";
      if (!UUID_PATTERN.test(alumniId) || typeof body.consent !== "boolean") {
        return tenantJson(access, { error: "consentement_invalide" }, { status: 400 });
      }
      const { data, error } = await admin
        .from("alumni_profiles")
        .update({
          communications_consent: body.consent,
          consent_updated_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", alumniId)
        .eq("school_id", access.school.id)
        .select("id,communications_consent")
        .maybeSingle();
      if (error) {
        const missing = isMissingTable(error.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "consentement_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      if (!data) {
        return tenantJson(access, { error: "alumni_introuvable" }, { status: 404 });
      }
      await admin.from("career_events").insert({
        school_id: access.school.id,
        event_type: "consent_changed",
        alumni_id: alumniId,
        actor_user_id: access.userId,
        detail: body.consent ? "consentement accorde" : "consentement retire",
      });
      return tenantJson(access, { alumni: data });
    }

    return tenantJson(access, { error: "type_invalide" }, { status: 400 });
  } catch {
    return tenantJson(access, { error: "carriere_indisponible" }, { status: 500 });
  }
}
