import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSignedInAccount } from "@/lib/account-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";

/**
 * GET /api/platform/operations — lecture opérateur plateforme (#210/#213).
 * Dev uniquement : un compte tenant est refusé (403), jamais de vue
 * plateforme depuis un établissement. Retourne les établissements avec
 * l'état de leur abonnement et les runs de provisionnement avec leurs
 * étapes, pour alimenter l'écran /platform/operations. Les mutations
 * passent par les routes existantes (transition, advance), qui
 * revérifient rôle, motif et idempotence côté serveur.
 * Repli 503 tant que les migrations abonnements/provisionnement ne
 * sont pas appliquées.
 */

function isMissing(code: string | undefined): boolean {
  return (
    code === "42P01" || code === "PGRST205" || code === "42703" || code === "PGRST204"
  );
}

export async function GET(request: NextRequest) {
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
    max: 60,
    windowMs: 60_000,
    keyPrefix: "platform:operations",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  try {
    const admin = createSupabaseAdmin();
    const [schools, subscriptions, runs] = await Promise.all([
      admin
        .from("schools")
        .select("id,name,slug,status,is_demo")
        .order("name", { ascending: true })
        .limit(500),
      admin
        .from("school_subscriptions")
        .select(
          "id,school_id,status,current_period_end,trial_end,contract_rule_validated,suspended_at,suspension_reason"
        )
        .limit(500),
      admin
        .from("provisioning_runs")
        .select("id,school_id,slug,plan_code,status,created_at,completed_at")
        .order("created_at", { ascending: false })
        .limit(100),
    ]);
    for (const result of [schools, subscriptions, runs]) {
      if (result.error) {
        const missing = isMissing(result.error.code);
        return NextResponse.json(
          { error: missing ? "fonctionnalite_non_deployee" : "operations_indisponibles" },
          { status: missing ? 503 : 500 }
        );
      }
    }

    const runIds = (runs.data ?? []).map((run) => run.id as string);
    let steps: Array<Record<string, unknown>> = [];
    if (runIds.length > 0) {
      const stepsResult = await admin
        .from("provisioning_steps")
        .select("run_id,step,status,detail,attempted_at")
        .in("run_id", runIds)
        .limit(1000);
      if (stepsResult.error) {
        const missing = isMissing(stepsResult.error.code);
        return NextResponse.json(
          { error: missing ? "fonctionnalite_non_deployee" : "operations_indisponibles" },
          { status: missing ? 503 : 500 }
        );
      }
      steps = stepsResult.data ?? [];
    }

    const subscriptionBySchool = new Map(
      (subscriptions.data ?? []).map((sub) => [sub.school_id as string, sub])
    );
    const stepsByRun = new Map<string, Array<Record<string, unknown>>>();
    for (const step of steps) {
      const list = stepsByRun.get(step.run_id as string) ?? [];
      list.push(step);
      stepsByRun.set(step.run_id as string, list);
    }

    const response = NextResponse.json(
      {
        schools: (schools.data ?? []).map((school) => ({
          ...school,
          subscription: subscriptionBySchool.get(school.id as string) ?? null,
        })),
        provisioning_runs: (runs.data ?? []).map((run) => ({
          ...run,
          steps: stepsByRun.get(run.id as string) ?? [],
        })),
      },
      { headers: { "Cache-Control": "private, no-store, max-age=0" } }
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
