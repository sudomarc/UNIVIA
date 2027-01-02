
import { NextResponse, type NextRequest } from "next/server";
import { requirePlatformAccess, withActorSession } from "@/lib/platform-service-auth";
import {
  MUST_CHANGE_PASSWORD_KEY,
  generateTemporaryPassword,
} from "@/lib/platform-school-accounts";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  isValidPlatformAccountName,
  isValidPlatformAccountPassword,
} from "@/lib/platform-account-validation";

type Context = { params: Promise<{ userId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: NextRequest, context: Context) {
  const { userId } = await context.params;
  if (!UUID.test(userId)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }

  const guard = await requirePlatformAccess(request);
  if ("response" in guard) return guard.response;

  const rateLimit = applyRateLimit(request, {
    max: 5,
    windowMs: 60_000,
    keyPrefix: "platform:accounts:update",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as { full_name?: unknown; password?: unknown; status?: unknown; reset_password?: unknown };
  const keys = Object.keys(body);
  if (keys.some((key) => key !== "full_name" && key !== "password" && key !== "status" && key !== "reset_password")) {
    return NextResponse.json({ error: "champs_non_autorises" }, { status: 400 });
  }
  const hasName = Object.prototype.hasOwnProperty.call(body, "full_name");
  const hasPassword = Object.prototype.hasOwnProperty.call(body, "password");
  const hasStatus = Object.prototype.hasOwnProperty.call(body, "status");
  const hasReset = body.reset_password === true;
  if (body.reset_password !== undefined && !hasReset) {
    return NextResponse.json({ error: "champs_non_autorises" }, { status: 400 });
  }
  if (!hasName && !hasPassword && !hasStatus && !hasReset) {
    return NextResponse.json({ error: "aucune_modification" }, { status: 400 });
  }
  if ((hasStatus || hasReset) && (hasName || hasPassword || (hasStatus && hasReset))) {
    return NextResponse.json({ error: "champs_non_autorises" }, { status: 400 });
  }
  if (hasName && !isValidPlatformAccountName(body.full_name)) {
    return NextResponse.json({ error: "nom_invalide" }, { status: 400 });
  }
  if (hasPassword && !isValidPlatformAccountPassword(body.password)) {
    return NextResponse.json({ error: "mot_de_passe_invalide" }, { status: 400 });
  }
  if (hasStatus && body.status !== "active" && body.status !== "suspended") {
    return NextResponse.json({ error: "statut_invalide" }, { status: 400 });
  }

  try {
    const admin = createSupabaseAdmin();
    const { data: membership, error: membershipError } = await admin.from("school_memberships")
      .select("school_id,role,status")
      .eq("user_id", userId)
      .maybeSingle();
    if (membershipError || !membership) {
      return NextResponse.json({ error: "compte_ecole_introuvable" }, { status: 404 });
    }

    const { data: userResult, error: userError } = await admin.auth.admin.getUserById(userId);
    if (userError || !userResult.user) {
      return NextResponse.json({ error: "compte_ecole_introuvable" }, { status: 404 });
    }

    if (hasStatus) {
      const nextStatus = body.status as "active" | "suspended";
      if (nextStatus === membership.status) {
        const response = NextResponse.json({ ok: true, status: nextStatus, audit_warning: false });
        return withActorSession(response, guard.actor);
      }

      if (membership.role === "director" && membership.status === "active" && nextStatus === "suspended") {
        const { count, error } = await admin.from("school_memberships")
          .select("id", { count: "exact", head: true })
          .eq("school_id", membership.school_id)
          .eq("role", "director")
          .eq("status", "active");
        if (error) return NextResponse.json({ error: "mise_a_jour_compte_impossible" }, { status: 500 });
        if ((count ?? 0) <= 1) {
          return NextResponse.json({ error: "dernier_directeur_protege" }, { status: 409 });
        }
      }

      const { error: statusError } = await admin.from("school_memberships")
        .update({ status: nextStatus })
        .eq("school_id", membership.school_id)
        .eq("user_id", userId);
      if (statusError) {
        return NextResponse.json({ error: "mise_a_jour_compte_impossible" }, { status: 500 });
      }

      const { error: auditError } = await admin.from("audit_logs").insert({
        school_id: membership.school_id,
        actor_id: guard.actor.userId,
        actor_role: guard.actor.role,
        action: nextStatus === "active" ? "ACCOUNT_ENABLE" : "ACCOUNT_DISABLE",
        entity_table: "school_memberships",
        entity_id: userId,
        old_data: { status: membership.status },
        new_data: { status: nextStatus },
      });

      const response = NextResponse.json({
        ok: true,
        status: nextStatus,
        audit_warning: Boolean(auditError),
      });
      return withActorSession(response, guard.actor);
    }

    if (hasReset) {
      // Nouveau mot de passe temporaire, retourné une seule fois, jamais
      // journalisé. Changement obligatoire à la prochaine connexion.
      const temporaryPassword = generateTemporaryPassword();
      const appMetadata = {
        ...(userResult.user.app_metadata ?? {}),
        [MUST_CHANGE_PASSWORD_KEY]: true,
      };
      const { error: resetError } = await admin.auth.admin.updateUserById(userId, {
        password: temporaryPassword,
        app_metadata: appMetadata,
      });
      if (resetError) {
        return NextResponse.json({ error: "mise_a_jour_compte_impossible" }, { status: 500 });
      }
      const { error: auditError } = await admin.from("audit_logs").insert({
        school_id: membership.school_id,
        actor_id: guard.actor.userId,
        actor_role: guard.actor.role,
        action: "PASSWORD_RESET",
        entity_table: "auth.users",
        entity_id: userId,
        new_data: { temporary_password: true },
        reason: guard.actor.kind === "service" ? "Pont admin Carbone" : null,
      });
      const response = NextResponse.json({
        ok: true,
        temporary_password: temporaryPassword,
        must_change_password: true,
        audit_warning: Boolean(auditError),
      }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
      return withActorSession(response, guard.actor);
    }

    const attributes: { user_metadata?: Record<string, unknown>; password?: string } = {};
    const nextName = hasName && typeof body.full_name === "string" ? body.full_name.trim() : null;
    const oldMetadata = userResult.user.user_metadata &&
      typeof userResult.user.user_metadata === "object" &&
      !Array.isArray(userResult.user.user_metadata)
      ? userResult.user.user_metadata as Record<string, unknown>
      : {};

    if (nextName !== null) {
      attributes.user_metadata = { ...oldMetadata, full_name: nextName };
    }
    if (hasPassword && typeof body.password === "string") {
      attributes.password = body.password;
    }

    const { error: updateError } = await admin.auth.admin.updateUserById(userId, attributes);
    if (updateError) {
      return NextResponse.json({ error: "mise_a_jour_compte_impossible" }, { status: 500 });
    }

    const auditRows: Array<Record<string, unknown>> = [];
    if (nextName !== null) {
      auditRows.push({
        school_id: membership.school_id,
        actor_id: guard.actor.userId,
        actor_role: guard.actor.role,
        action: "UPDATE",
        entity_table: "auth.users",
        entity_id: userId,
        old_data: { full_name: typeof oldMetadata.full_name === "string" ? oldMetadata.full_name : null },
        new_data: { full_name: nextName },
      });
    }
    if (hasPassword) {
      auditRows.push({
        school_id: membership.school_id,
        actor_id: guard.actor.userId,
        actor_role: guard.actor.role,
        action: "PASSWORD_RESET",
        entity_table: "auth.users",
        entity_id: userId,
        new_data: { password_changed: true },
      });
    }
    const { error: auditError } = await admin.from("audit_logs").insert(auditRows);

    const response = NextResponse.json({
      ok: true,
      full_name: nextName,
      password_updated: hasPassword,
      audit_warning: Boolean(auditError),
    });
    return withActorSession(response, guard.actor);
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}
