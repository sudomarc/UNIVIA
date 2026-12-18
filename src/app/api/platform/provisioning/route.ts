import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSignedInAccount } from "@/lib/account-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  PROVISIONING_STEPS,
  provisioningSnapshot,
  remainingProvisioningSteps,
  validateProvisioningInput,
  type ProvisioningStep,
  type StepStatus,
} from "@/lib/provisioning";

/**
 * POST /api/platform/provisioning — provisionnement idempotent (#213).
 *
 * Plateforme (dev) uniquement, clé d'idempotence obligatoire : rejouer
 * la même demande rend le même run sans doublon. Étapes automatisées
 * ici : validation et création du tenant. Abonnement, entitlements,
 * invitation du Directeur, paramètres académiques, isolation et porte
 * d'acceptation restent des étapes journalisées à exécuter selon le
 * runbook (docs/ONBOARDING_ECOLE.md) — jamais de mot de passe
 * temporaire, aucune donnée copiée d'un autre établissement.
 * Repli 503 tant que la migration 20261227000021 n'est pas appliquée.
 */
export async function POST(request: NextRequest) {
  const account = await resolveSignedInAccount(
    requestAccessToken(request) ?? "",
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!account) {
    return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  }
  if (account.role !== "dev") {
    return NextResponse.json({ error: "role_dev_requis" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "platform:provisioning",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const idempotencyKey = request.headers.get("idempotency-key")?.trim() ?? "";
  if (idempotencyKey.length < 8 || idempotencyKey.length > 200) {
    return NextResponse.json(
      { error: "cle_idempotence_requise" },
      { status: 400 }
    );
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
  const validated = validateProvisioningInput(
    payload as Record<string, string>
  );
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  const input = validated.value;

  try {
    const admin = createSupabaseAdmin();

    const { data: existingRun, error: existingError } = await admin
      .from("provisioning_runs")
      .select("id,school_id,slug,plan_code,status")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (existingError) {
      const missing =
        existingError.code === "42P01" || existingError.code === "PGRST205";
      return NextResponse.json(
        {
          error: missing
            ? "fonctionnalite_non_deployee"
            : "provisionnement_indisponible",
        },
        { status: missing ? 503 : 500 }
      );
    }
    if (existingRun) {
      const { data: steps } = await admin
        .from("provisioning_steps")
        .select("step,status")
        .eq("run_id", existingRun.id);
      const statuses = Object.fromEntries(
        (steps ?? []).map((row) => [row.step, row.status])
      ) as Partial<Record<ProvisioningStep, StepStatus>>;
      const response = NextResponse.json({
        run: existingRun,
        remaining_steps: remainingProvisioningSteps(statuses),
        replayed: true,
      });
      if (account.session) setSessionCookies(response, account.session);
      return response;
    }

    const { data: existingSchool } = await admin
      .from("schools")
      .select("id,slug")
      .eq("slug", input.slug)
      .maybeSingle();
    if (existingSchool) {
      return NextResponse.json(
        { error: "slug_deja_utilise" },
        { status: 409 }
      );
    }

    const schoolId = randomUUID();
    const { error: schoolError } = await admin.from("schools").insert({
      id: schoolId,
      name: input.name,
      slug: input.slug,
      status: "active",
      is_demo: false,
    });
    if (schoolError) {
      return NextResponse.json(
        {
          error:
            schoolError.code === "23505"
              ? "slug_deja_utilise"
              : "creation_etablissement_impossible",
        },
        { status: schoolError.code === "23505" ? 409 : 500 }
      );
    }

    const { data: run, error: runError } = await admin
      .from("provisioning_runs")
      .insert({
        idempotency_key: idempotencyKey,
        school_id: schoolId,
        slug: input.slug,
        plan_code: input.plan_code,
        status: "in_progress",
        input_snapshot: provisioningSnapshot(input),
        created_by: account.user.id,
      })
      .select("id,school_id,slug,plan_code,status")
      .single();
    if (runError || !run) {
      return NextResponse.json(
        { error: "journal_provisionnement_impossible", school_id: schoolId },
        { status: 500 }
      );
    }

    const now = new Date().toISOString();
    await admin.from("provisioning_steps").insert(
      PROVISIONING_STEPS.map((step) => ({
        run_id: run.id,
        step,
        status:
          step === "validate_input" || step === "create_tenant"
            ? "done"
            : "pending",
        attempted_at:
          step === "validate_input" || step === "create_tenant" ? now : null,
      }))
    );
    await admin.from("audit_logs").insert({
      school_id: schoolId,
      actor_id: account.user.id,
      actor_role: "dev",
      action: "INSERT",
      entity_table: "provisioning_runs",
      entity_id: run.id,
      new_data: { slug: input.slug, plan_code: input.plan_code },
    });

    const response = NextResponse.json(
      {
        run,
        remaining_steps: remainingProvisioningSteps({
          validate_input: "done",
          create_tenant: "done",
        }),
        replayed: false,
      },
      { status: 201 }
    );
    if (account.session) setSessionCookies(response, account.session);
    return response;
  } catch {
    return NextResponse.json(
      { error: "configuration_admin_indisponible" },
      { status: 503 }
    );
  }
}
