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
  checkLoan,
  validateLibraryActivation,
  type CopyStatus,
  type LoanRule,
} from "@/lib/library";

type Context = { params: Promise<{ slug: string }> };

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

/**
 * GET /api/schools/[slug]/library — réglage du module (désactivé par
 * défaut) et catalogue du tenant (#439). Repli 503 avant migration
 * 20261227000029.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_read",
    "teacher_workspace",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  try {
    const admin = createSupabaseAdmin();
    const [settings, titles] = await Promise.all([
      admin
        .from("library_settings")
        .select("school_id,enabled,validated_need_reference")
        .eq("school_id", access.school.id)
        .maybeSingle(),
      admin
        .from("library_titles")
        .select("id,title,authors,publisher,isbn,edition,subjects,language")
        .eq("school_id", access.school.id)
        .order("title")
        .limit(200),
    ]);
    const error = settings.error ?? titles.error;
    if (error) {
      const missing = isMissingTable(error.code);
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "bibliotheque_indisponible" },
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
      titles: enabled ? (titles.data ?? []) : [],
    });
  } catch {
    return tenantJson(access, { error: "bibliotheque_indisponible" }, { status: 500 });
  }
}

/**
 * POST — réglage du module, titre, exemplaire ou prêt. Direction/Admin/
 * Scolarité pour la gestion ; prêt seulement si module activé, règle
 * approuvée et exemplaire disponible (concurrence optimiste).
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
    keyPrefix: "tenant:library",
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
      const validated = validateLibraryActivation({
        enabled,
        validated_need_reference: reference,
      });
      if (!validated.ok) {
        return tenantJson(access, { error: validated.error }, { status: 400 });
      }
      const { data, error } = await admin
        .from("library_settings")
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

    if (body.kind === "title") {
      const title = typeof body.title === "string" ? body.title.trim() : "";
      if (title.length < 1 || title.length > 500) {
        return tenantJson(access, { error: "titre_invalide" }, { status: 400 });
      }
      const { data, error } = await admin
        .from("library_titles")
        .insert({
          school_id: access.school.id,
          title,
          authors: typeof body.authors === "string" ? body.authors.slice(0, 500) : null,
          isbn: typeof body.isbn === "string" ? body.isbn : null,
        })
        .select("id,title,authors,isbn")
        .single();
      if (error) {
        const missing = isMissingTable(error.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "creation_impossible" },
          { status: missing ? 503 : 500 }
        );
      }
      return tenantJson(access, { title: data }, { status: 201 });
    }

    if (body.kind === "loan") {
      const copyId = typeof body.copy_id === "string" ? body.copy_id : "";
      const memberUserId =
        typeof body.member_user_id === "string" ? body.member_user_id : "";
      if (!UUID_PATTERN.test(copyId) || !UUID_PATTERN.test(memberUserId)) {
        return tenantJson(access, { error: "pret_invalide" }, { status: 400 });
      }

      const [settings, copy, member, rule, activeLoans] = await Promise.all([
        admin
          .from("library_settings")
          .select("enabled,validated_need_reference")
          .eq("school_id", access.school.id)
          .maybeSingle(),
        admin
          .from("library_copies")
          .select("id,status,version")
          .eq("id", copyId)
          .eq("school_id", access.school.id)
          .maybeSingle(),
        admin
          .from("school_memberships")
          .select("user_id")
          .eq("school_id", access.school.id)
          .eq("user_id", memberUserId)
          .eq("status", "active")
          .maybeSingle(),
        admin
          .from("library_loan_rules")
          .select(
            "loan_days,max_concurrent_loans,penalty_per_day_gnf,status,approved_by"
          )
          .eq("school_id", access.school.id)
          .eq("status", "approved")
          .order("version", { ascending: false })
          .limit(1)
          .maybeSingle(),
        admin
          .from("library_loans")
          .select("id", { count: "exact", head: true })
          .eq("school_id", access.school.id)
          .eq("member_user_id", memberUserId)
          .is("returned_at", null),
      ]);
      const readError =
        settings.error ?? copy.error ?? member.error ?? rule.error;
      if (readError) {
        const missing = isMissingTable(readError.code);
        return tenantJson(
          access,
          { error: missing ? "fonctionnalite_non_deployee" : "pret_indisponible" },
          { status: missing ? 503 : 500 }
        );
      }
      if (!copy.data) {
        return tenantJson(access, { error: "exemplaire_introuvable" }, { status: 404 });
      }

      const loanRule: LoanRule = rule.data
        ? {
            status: "approved",
            loan_days: rule.data.loan_days,
            max_concurrent_loans: rule.data.max_concurrent_loans,
            penalty_per_day_gnf: rule.data.penalty_per_day_gnf,
            approved_by: rule.data.approved_by,
          }
        : {
            status: "draft",
            loan_days: 1,
            max_concurrent_loans: 1,
            penalty_per_day_gnf: null,
            approved_by: null,
          };
      const decision = checkLoan({
        settings: {
          enabled: settings.data?.enabled ?? false,
          validated_need_reference:
            settings.data?.validated_need_reference ?? null,
        },
        copyStatus: copy.data.status as CopyStatus,
        memberAuthorized: Boolean(member.data),
        rule: loanRule,
        activeLoanCount: activeLoans.count ?? 0,
      });
      if (!decision.allowed) {
        return tenantJson(access, { error: decision.error }, { status: 403 });
      }

      // Concurrence optimiste : un seul prêt gagne l'exemplaire.
      const { data: claimed, error: claimError } = await admin
        .from("library_copies")
        .update({
          status: "on_loan",
          version: copy.data.version + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("id", copyId)
        .eq("school_id", access.school.id)
        .eq("status", "available")
        .eq("version", copy.data.version)
        .select("id")
        .maybeSingle();
      if (claimError || !claimed) {
        return tenantJson(access, { error: "exemplaire_deja_prete" }, { status: 409 });
      }

      const dueAt = new Date(
        Date.now() + decision.dueInDays * 86_400_000
      ).toISOString();
      const { data: loan, error: loanError } = await admin
        .from("library_loans")
        .insert({
          school_id: access.school.id,
          copy_id: copyId,
          member_user_id: memberUserId,
          due_at: dueAt,
          created_by: access.userId,
        })
        .select("id,copy_id,member_user_id,loaned_at,due_at")
        .single();
      if (loanError || !loan) {
        await admin
          .from("library_copies")
          .update({ status: "available", version: copy.data.version + 2 })
          .eq("id", copyId)
          .eq("school_id", access.school.id);
        return tenantJson(access, { error: "pret_impossible" }, { status: 500 });
      }

      await admin.from("library_events").insert({
        school_id: access.school.id,
        event_type: "loan_created",
        copy_id: copyId,
        loan_id: loan.id,
        actor_user_id: access.userId,
      });
      return tenantJson(access, { loan }, { status: 201 });
    }

    return tenantJson(access, { error: "type_invalide" }, { status: 400 });
  } catch {
    return tenantJson(access, { error: "bibliotheque_indisponible" }, { status: 500 });
  }
}
