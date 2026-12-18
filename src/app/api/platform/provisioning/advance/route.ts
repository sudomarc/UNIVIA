import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSignedInAccount } from "@/lib/account-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { UUID_PATTERN } from "@/lib/academic-route-auth";
import {
  PROVISIONING_STEPS,
  provisioningComplete,
  remainingProvisioningSteps,
  type ProvisioningStep,
  type StepStatus,
} from "@/lib/provisioning";

/**
 * POST /api/platform/provisioning/advance — avancement idempotent d'un
 * run de provisionnement (#213), plateforme (dev) uniquement.
 *
 * Étapes exécutables serveur : create_subscription (période fournie
 * explicitement par l'opérateur, aucune durée inventée),
 * resolve_entitlements (vérification), init_academic_settings
 * (réglages par défaut du tenant), verify_isolation (contrôles
 * tenant). invite_director et acceptance_gate restent manuelles :
 * aucun e-mail réel n'est envoyé par cette route, l'étape est refusée
 * en 409 avec la raison. Rejouer une étape terminée est sans effet.
 * Repli 503 tant que la migration 20261227000021 n'est pas appliquée.
 */

const MANUAL_STEPS = new Set<ProvisioningStep>(["invite_director", "acceptance_gate"]);

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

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
    max: 20,
    windowMs: 60_000,
    keyPrefix: "platform:provisioning-advance",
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
  const body = payload as Record<string, unknown>;
  const runId = typeof body.run_id === "string" ? body.run_id : "";
  const step = typeof body.step === "string" ? body.step : "";
  if (!UUID_PATTERN.test(runId) || !(PROVISIONING_STEPS as readonly string[]).includes(step)) {
    return NextResponse.json({ error: "etape_invalide" }, { status: 400 });
  }
  const provisioningStep = step as ProvisioningStep;
  if (MANUAL_STEPS.has(provisioningStep)) {
    return NextResponse.json(
      {
        error: "etape_manuelle",
        detail:
          provisioningStep === "invite_director"
            ? "Invitation du Directeur par lien sûr selon le runbook ; aucun e-mail réel envoyé par cette route."
            : "Porte d'acceptation humaine selon le runbook.",
      },
      { status: 409 }
    );
  }

  try {
    const admin = createSupabaseAdmin();
    const { data: run, error: runError } = await admin
      .from("provisioning_runs")
      .select("id,school_id,slug,plan_code,status")
      .eq("id", runId)
      .maybeSingle();
    if (runError) {
      const missing = isMissingTable(runError.code);
      return NextResponse.json(
        { error: missing ? "fonctionnalite_non_deployee" : "provisionnement_indisponible" },
        { status: missing ? 503 : 500 }
      );
    }
    if (!run || !run.school_id) {
      return NextResponse.json({ error: "run_introuvable" }, { status: 404 });
    }

    const { data: stepRows, error: stepsError } = await admin
      .from("provisioning_steps")
      .select("step,status")
      .eq("run_id", run.id);
    if (stepsError) {
      return NextResponse.json({ error: "provisionnement_indisponible" }, { status: 500 });
    }
    const statuses = Object.fromEntries(
      (stepRows ?? []).map((row) => [row.step, row.status])
    ) as Partial<Record<ProvisioningStep, StepStatus>>;

    const respond = (extra: Record<string, unknown>, status = 200) => {
      const response = NextResponse.json(
        {
          run_id: run.id,
          step: provisioningStep,
          remaining_steps: remainingProvisioningSteps(statuses),
          complete: provisioningComplete(statuses),
          ...extra,
        },
        { status }
      );
      if (account.session) setSessionCookies(response, account.session);
      return response;
    };

    if (statuses[provisioningStep] === "done") {
      return respond({ replayed: true });
    }
    // Ordre du journal : ne pas sauter une étape précédente non terminée
    // (hors étapes manuelles, qui peuvent rester en attente).
    const index = PROVISIONING_STEPS.indexOf(provisioningStep);
    const blocking = PROVISIONING_STEPS.slice(0, index).filter(
      (previous) => !MANUAL_STEPS.has(previous) && statuses[previous] !== "done"
    );
    if (blocking.length > 0) {
      return respond({ error: "etape_precedente_incomplete", blocking }, 409);
    }

    const schoolId = run.school_id as string;
    let detail: string | null = null;

    if (provisioningStep === "create_subscription") {
      const periodEnd = typeof body.current_period_end === "string" ? body.current_period_end : "";
      const trialEnd = typeof body.trial_end === "string" ? body.trial_end : null;
      const status = body.status === "active" ? "active" : "trial";
      if (!Number.isFinite(Date.parse(periodEnd))) {
        return NextResponse.json(
          { error: "periode_abonnement_requise" },
          { status: 400 }
        );
      }
      const { data: existing } = await admin
        .from("school_subscriptions")
        .select("id")
        .eq("school_id", schoolId)
        .maybeSingle();
      if (!existing) {
        const { data: plan, error: planError } = await admin
          .from("plans")
          .select("id,code,is_active")
          .eq("code", run.plan_code)
          .maybeSingle();
        if (planError || !plan || !plan.is_active) {
          return NextResponse.json({ error: "plan_introuvable" }, { status: 409 });
        }
        const { error: insertError } = await admin.from("school_subscriptions").insert({
          school_id: schoolId,
          plan_id: plan.id,
          status,
          current_period_end: new Date(periodEnd).toISOString(),
          trial_end: trialEnd ? new Date(trialEnd).toISOString() : null,
        });
        if (insertError) {
          return NextResponse.json({ error: "creation_abonnement_impossible" }, { status: 500 });
        }
      }
      detail = existing ? "Abonnement déjà présent, aucun doublon." : "Abonnement créé.";
    } else if (provisioningStep === "resolve_entitlements") {
      const { data: entitlements, error } = await admin
        .from("school_entitlements")
        .select("school_id")
        .eq("school_id", schoolId)
        .maybeSingle();
      if (error || !entitlements) {
        return respond({ error: "entitlements_absents" }, 409);
      }
      detail = "Entitlements résolus pour le tenant.";
    } else if (provisioningStep === "init_academic_settings") {
      const { error } = await admin
        .from("school_settings")
        .upsert(
          { school_id: schoolId },
          { onConflict: "school_id", ignoreDuplicates: true }
        );
      if (error) {
        return NextResponse.json({ error: "reglages_impossibles" }, { status: 500 });
      }
      detail = "Réglages du tenant initialisés (défauts du schéma).";
    } else if (provisioningStep === "verify_isolation") {
      const [school, subscription, entitlements, foreignMemberships] =
        await Promise.all([
          admin.from("schools").select("id,slug").eq("id", schoolId).maybeSingle(),
          admin
            .from("school_subscriptions")
            .select("id,school_id")
            .eq("school_id", schoolId)
            .maybeSingle(),
          admin
            .from("school_entitlements")
            .select("school_id")
            .eq("school_id", schoolId)
            .maybeSingle(),
          admin
            .from("school_memberships")
            .select("id", { count: "exact", head: true })
            .eq("school_id", schoolId)
            .neq("status", "active"),
        ]);
      if (
        school.error || !school.data || school.data.slug !== run.slug ||
        !subscription.data || subscription.data.school_id !== schoolId ||
        !entitlements.data
      ) {
        return respond({ error: "isolation_non_prouvee" }, 409);
      }
      detail = `Isolation vérifiée : tenant, abonnement et entitlements alignés (${foreignMemberships.count ?? 0} membership non active).`;
    } else {
      // validate_input / create_tenant sont terminées à la création du run.
      return respond({ error: "etape_deja_journalisee" }, 409);
    }

    const now = new Date().toISOString();
    const { error: stepError } = await admin
      .from("provisioning_steps")
      .update({ status: "done", detail, attempted_at: now })
      .eq("run_id", run.id)
      .eq("step", provisioningStep);
    if (stepError) {
      return NextResponse.json({ error: "journal_etape_impossible" }, { status: 500 });
    }
    statuses[provisioningStep] = "done";

    await admin.from("audit_logs").insert({
      school_id: schoolId,
      actor_id: account.user.id,
      actor_role: "dev",
      action: "UPDATE",
      entity_table: "provisioning_steps",
      entity_id: run.id,
      new_data: { step: provisioningStep, status: "done" },
    });

    return respond({ replayed: false, detail });
  } catch {
    return NextResponse.json(
      { error: "configuration_admin_indisponible" },
      { status: 503 }
    );
  }
}
