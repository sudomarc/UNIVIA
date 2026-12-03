import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string }> };

/**
 * Verify an opaque QR token inside the authenticated tenant and journal the
 * attempt. The QR never carries personal data; this endpoint only resolves the
 * current server-generated token.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!["director", "admin", "registrar", "teacher"].includes(access.role)) {
    return tenantJson(access, { error: "permission_pointage_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 120, windowMs: 60_000, keyPrefix: "tenant:students:verify-qr" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  const source = body?.source === "pwa" || body?.source === "mobile" || body?.source === "web" ? body.source : "api";
  if (!token || token.length > 64) {
    return tenantJson(access, { error: "code_qr_requis" }, { status: 400 });
  }

  const log = async (outcome: string, reason: string, studentId: string | null) => {
    await access.supabase.rpc("log_student_qr_scan", {
      p_school_id: access.school.id,
      p_token: token,
      p_outcome: outcome,
      p_reason: reason,
      p_source: source,
      p_student_id: studentId,
    });
  };

  const { data: active, error: activeError } = await access.supabase.from("students")
    .select("id,nom,prenom,matricule,classe_id,archived_at")
    .eq("code_qr", token)
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .maybeSingle();
  if (activeError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });

  if (active && !active.archived_at) {
    await log("valid", "qr_verifie", active.id);
    return tenantJson(access, {
      valid: true,
      student: {
        id: active.id,
        nom: active.nom,
        prenom: active.prenom,
        matricule: active.matricule,
        classe_id: active.classe_id,
      },
    });
  }

  if (active?.archived_at) {
    await log("archived", "dossier_archive", active.id);
    return tenantJson(access, { valid: false, error: "etudiant_archive" }, { status: 410 });
  }

  const { data: revoked, error: revokedError } = await access.supabase.rpc("is_student_qr_revoked", {
    p_school_id: access.school.id,
    p_token: token,
  });
  if (revokedError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (revoked) {
    await log("revoked", "qr_revoque", null);
    return tenantJson(access, { valid: false, error: "qr_revoque" }, { status: 410 });
  }

  await log("invalid", "qr_inconnu", null);
  return tenantJson(access, { valid: false, error: "qr_invalide" }, { status: 404 });
}
