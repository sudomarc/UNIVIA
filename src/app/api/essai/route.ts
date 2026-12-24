import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { annualLicensePriceLabel } from "@/lib/public-pricing";
import {
  startFreeTrial,
  validateTrialSignup,
  type TrialRepository,
} from "@/lib/trial-signup";

/**
 * POST /api/essai — essai libre sans carte bancaire (#592).
 *
 * Parcours public : l'établissement fournit uniquement son nom et
 * l'e-mail du directeur. Le serveur crée le tenant, l'abonnement en
 * essai, les entitlements et envoie l'invitation directeur PAR E-MAIL à
 * l'adresse fournie : aucun lien d'accès n'est jamais renvoyé à
 * l'appelant (sinon n'importe qui créerait un compte directeur au nom
 * d'un tiers). Aucun champ de carte n'est demandé ni conservé.
 *
 * Désactivé par défaut : exige UNIVIA_TRIAL_SIGNUP_ENABLED=true côté
 * serveur (activation explicite par environnement, anti-abus) et une
 * URL publique absolue pour le lien d'invitation. Repli 503 sinon.
 */
export async function POST(request: NextRequest) {
  if (process.env.UNIVIA_TRIAL_SIGNUP_ENABLED !== "true") {
    return NextResponse.json({ error: "essai_non_active" }, { status: 503 });
  }
  const appOrigin = (() => {
    const raw = process.env.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_SITE_URL;
    try {
      const url = new URL(raw ?? "");
      return url.protocol === "https:" ? url.origin : null;
    } catch {
      return null;
    }
  })();
  if (!appOrigin) {
    return NextResponse.json(
      { error: "configuration_admin_indisponible" },
      { status: 503 }
    );
  }
  const rl = applyRateLimit(request, {
    max: 5,
    windowMs: 60_000,
    keyPrefix: "public:trial",
  });
  if (!rl.allowed) {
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
  const checked = validateTrialSignup({
    school_name: body.school_name,
    director_email: body.director_email,
  });
  if (!checked.ok) {
    return NextResponse.json({ error: checked.error }, { status: 400 });
  }

  let admin: ReturnType<typeof createSupabaseAdmin>;
  try {
    admin = createSupabaseAdmin();
  } catch {
    return NextResponse.json(
      { error: "configuration_admin_indisponible" },
      { status: 503 }
    );
  }

  const repo: TrialRepository = {
    async slugExists(slug) {
      const { data, error } = await admin
        .from("schools")
        .select("id")
        .eq("slug", slug)
        .maybeSingle();
      if (error) throw new Error("verification_slug_impossible");
      return Boolean(data);
    },
    async createSchool(school) {
      const { error } = await admin.from("schools").insert(school);
      if (error) throw new Error(error.code === "23505" ? "slug_indisponible" : "creation_etablissement_impossible");
    },
    async createTrialSubscription(subscription) {
      const { data: plan, error: planError } = await admin
        .from("plans")
        .select("id")
        .eq("code", subscription.plan_code)
        .maybeSingle();
      if (planError || !plan) throw new Error("plan_essai_introuvable");
      const { error } = await admin.from("school_subscriptions").insert({
        school_id: subscription.school_id,
        plan_id: plan.id,
        status: subscription.status,
        billing_cycle: subscription.billing_cycle,
        current_period_start: subscription.current_period_start,
        current_period_end: subscription.current_period_end,
        trial_end: subscription.trial_end,
        grace_period_days: subscription.grace_period_days,
      });
      if (error) throw new Error("creation_abonnement_impossible");
    },
    async createTrialEntitlements(entitlements) {
      const { data: plan, error: planError } = await admin
        .from("plans")
        .select("id")
        .eq("code", entitlements.plan_code)
        .maybeSingle();
      if (planError || !plan) throw new Error("plan_essai_introuvable");
      const { error } = await admin.from("school_entitlements").insert({
        school_id: entitlements.school_id,
        plan_id: plan.id,
        subscription_status: entitlements.subscription_status,
        active_modules: [...entitlements.active_modules],
        max_users: entitlements.max_users,
        max_students: entitlements.max_students,
        max_storage_gb: entitlements.max_storage_gb,
        can_use_module_academic: entitlements.can_use_module_academic,
        can_use_module_finance: entitlements.can_use_module_finance,
        can_use_module_admin: entitlements.can_use_module_admin,
        can_use_module_communication: entitlements.can_use_module_communication,
        computed_by: "self_service_trial",
      });
      if (error) throw new Error("entitlements_essai_impossibles");
    },
    async createDirectorAccess(input) {
      const { data, error } = await admin.auth.admin.inviteUserByEmail(
        input.email,
        {
          redirectTo: `${appOrigin}/auth/complete`,
          data: { school_slug: input.school_slug, trial_end: input.trial_end },
        }
      );
      if (error || !data?.user) {
        throw new Error("invitation_directeur_impossible");
      }
      const { data: existingMembership, error: membershipError } = await admin
        .from("school_memberships")
        .select("id")
        .eq("user_id", data.user.id)
        .maybeSingle();
      if (membershipError) throw new Error("verification_membership_impossible");
      if (existingMembership) throw new Error("directeur_deja_rattache");
      const { error: insertError } = await admin.from("school_memberships").insert({
        school_id: input.school_id,
        user_id: data.user.id,
        role: "director",
        status: "active",
      });
      if (insertError) {
        throw new Error(
          insertError.code === "23505"
            ? "directeur_deja_rattache"
            : "membership_directeur_impossible"
        );
      }
      return { invitation_sent: true as const };
    },
    async rollback(schoolId) {
      await admin.from("school_entitlements").delete().eq("school_id", schoolId);
      await admin.from("school_subscriptions").delete().eq("school_id", schoolId);
      await admin.from("school_memberships").delete().eq("school_id", schoolId);
      await admin.from("schools").delete().eq("id", schoolId);
    },
  };

  const started = await startFreeTrial(repo, body, {
    schoolId: randomUUID(),
  });
  if (!started.ok) {
    return NextResponse.json(
      { error: started.error },
      { status: started.status }
    );
  }
  const result = started.result;
  return NextResponse.json(
    {
      trial: {
        school: {
          id: result.school.id,
          name: result.school.name,
          slug: result.school.slug,
        },
        subscription_status: result.subscription.status,
        trial_end: result.trial_end,
        card_required: result.card_required,
        manual_review_required: result.manual_review_required,
        active_modules: result.entitlements.active_modules,
        invitation_sent: result.invitation_sent,
      },
      price_reference: {
        license: "licence_annuelle",
        label: annualLicensePriceLabel(),
      },
    },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}
