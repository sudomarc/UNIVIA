import { type NextRequest } from "next/server";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
} from "@/lib/academic-route-auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { validateCampusActivation } from "@/lib/multi-campus";

type Context = { params: Promise<{ slug: string }> };

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

/**
 * GET /api/schools/[slug]/campuses — réglage multi-campus (désactivé par
 * défaut) et campus du tenant (#437). Direction/Admin. Repli 503 avant
 * migration 20261227000027.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!["director", "admin"].includes(access.role)) {
    return tenantJson(access, { error: "direction_uniquement" }, { status: 403 });
  }

  try {
    const admin = createSupabaseAdmin();
    const [settings, campuses] = await Promise.all([
      admin
        .from("school_campus_settings")
        .select("school_id,enabled,validated_need_reference,validated_travel_minutes")
        .eq("school_id", access.school.id)
        .maybeSingle(),
      admin
        .from("campuses")
        .select("id,code,name,status,created_at")
        .eq("school_id", access.school.id)
        .order("code"),
    ]);
    const error = settings.error ?? campuses.error;
    if (error) {
      const missing = isMissingTable(error.code);
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "campus_indisponibles" },
        { status: missing ? 503 : 500 }
      );
    }
    return tenantJson(access, {
      settings: settings.data ?? {
        school_id: access.school.id,
        enabled: false,
        validated_need_reference: null,
        validated_travel_minutes: null,
      },
      campuses: campuses.data ?? [],
    });
  } catch {
    return tenantJson(access, { error: "campus_indisponibles" }, { status: 500 });
  }
}

/**
 * POST — crée un campus désactivé, ou règle l'activation du module.
 * L'activation exige une référence de besoin réel validé.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!["director", "admin"].includes(access.role)) {
    return tenantJson(access, { error: "direction_uniquement" }, { status: 403 });
  }

  const rl = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "tenant:campuses",
  });
  if (!rl.allowed) {
    return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  }

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  try {
    const admin = createSupabaseAdmin();

    if (body.kind === "settings") {
      const enabled = body.enabled === true;
      const reference =
        typeof body.validated_need_reference === "string"
          ? body.validated_need_reference
          : null;
      const validated = validateCampusActivation({
        enabled,
        validated_need_reference: reference,
      });
      if (!validated.ok) {
        return tenantJson(access, { error: validated.error }, { status: 400 });
      }
      const { data, error } = await admin
        .from("school_campus_settings")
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

    if (body.kind === "campus") {
      const code = typeof body.code === "string" ? body.code.trim().toLowerCase() : "";
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(code) || name.length < 2 || name.length > 160) {
        return tenantJson(access, { error: "campus_invalide" }, { status: 400 });
      }
      const { data, error } = await admin
        .from("campuses")
        .insert({
          school_id: access.school.id,
          code,
          name,
          status: "disabled",
          created_by: access.userId,
        })
        .select("id,code,name,status")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        const conflict = error.code === "23505";
        return tenantJson(
          access,
          {
            error: missing
              ? "fonctionnalite_non_deployee"
              : conflict
                ? "code_deja_utilise"
                : "creation_impossible",
          },
          { status: missing ? 503 : conflict ? 409 : 500 }
        );
      }
      return tenantJson(access, { campus: data }, { status: 201 });
    }

    return tenantJson(access, { error: "type_invalide" }, { status: 400 });
  } catch {
    return tenantJson(access, { error: "creation_impossible" }, { status: 500 });
  }
}
