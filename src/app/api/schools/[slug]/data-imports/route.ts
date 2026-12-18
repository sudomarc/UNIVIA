import { type NextRequest } from "next/server";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
} from "@/lib/academic-route-auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  IMPORT_TEMPLATES,
  importErrorReport,
  isValidImportIdempotencyKey,
  planImport,
  type ImportDomain,
} from "@/lib/data-import";
import {
  MAX_IMPORT_FILE_BYTES,
  applyColumnMapping,
  parseImportCsv,
  parseImportXlsx,
} from "@/lib/data-import-parse";

type Context = { params: Promise<{ slug: string }> };

const MAX_ROWS = 2000;

/**
 * POST /api/schools/[slug]/data-imports — simulation d'import (#438).
 *
 * Dry-run uniquement à ce stade : même rapport de validation que
 * l'exécution, aucune écriture métier. Le lot et son journal sont
 * tracés avec clé d'idempotence par tenant. L'exécution réelle exige
 * autorisation, sauvegarde vérifiée, rapprochement et plan de retour ;
 * elle est refusée explicitement plutôt que simulée. Repli 503 avant
 * migration 20261227000028.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "tenant:data-imports",
  });
  if (!rl.allowed) {
    return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  }

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  if (body.mode !== undefined && body.mode !== "dry_run") {
    return tenantJson(
      access,
      { error: "execution_requiert_autorisation_et_sauvegarde" },
      { status: 403 }
    );
  }
  const domain =
    typeof body.domain === "string" && body.domain in IMPORT_TEMPLATES
      ? (body.domain as ImportDomain)
      : null;
  if (!domain) return tenantJson(access, { error: "domaine_invalide" }, { status: 400 });

  const idempotencyKey =
    typeof body.idempotency_key === "string" ? body.idempotency_key : "";
  if (!isValidImportIdempotencyKey(idempotencyKey)) {
    return tenantJson(access, { error: "cle_idempotence_invalide" }, { status: 400 });
  }
  // Deux entrées : lignes JSON, ou fichier CSV/XLSX en base64 parsé
  // côté serveur (#438). Le parsing ne produit que des lignes texte
  // pour le même plan dry-run ; aucune écriture métier.
  let rows: Record<string, unknown>[];
  if (body.format === "csv" || body.format === "xlsx") {
    const content =
      typeof body.content_base64 === "string" ? body.content_base64 : "";
    const buffer = Buffer.from(content, "base64");
    if (buffer.length === 0 || buffer.length > MAX_IMPORT_FILE_BYTES) {
      return tenantJson(access, { error: "fichier_trop_volumineux" }, { status: 400 });
    }
    const parsed =
      body.format === "csv"
        ? parseImportCsv(buffer.toString("utf8"))
        : parseImportXlsx(buffer);
    if (parsed.errors.length > 0) {
      return tenantJson(
        access,
        { error: "fichier_invalide", parse_errors: parsed.errors.slice(0, 20) },
        { status: 400 }
      );
    }
    const mapping: Record<string, string> = {};
    if (
      body.column_mapping &&
      typeof body.column_mapping === "object" &&
      !Array.isArray(body.column_mapping)
    ) {
      for (const [source, target] of Object.entries(body.column_mapping)) {
        if (typeof target === "string" && source.length <= 60 && target.length <= 60) {
          mapping[source.trim().toLowerCase()] = target.trim().toLowerCase();
        }
      }
    }
    rows = applyColumnMapping(parsed.rows, mapping);
  } else if (Array.isArray(body.rows)) {
    rows = body.rows.filter(
      (row): row is Record<string, unknown> =>
        Boolean(row) && typeof row === "object" && !Array.isArray(row)
    );
    if (rows.length !== body.rows.length) {
      return tenantJson(access, { error: "lignes_invalides" }, { status: 400 });
    }
  } else {
    return tenantJson(access, { error: "lignes_invalides" }, { status: 400 });
  }
  if (rows.length < 1 || rows.length > MAX_ROWS) {
    return tenantJson(access, { error: "limite_import_2000" }, { status: 400 });
  }

  try {
    const admin = createSupabaseAdmin();

    const { data: existingBatch, error: existingError } = await admin
      .from("import_batches")
      .select("id,domain,mode,status,counts")
      .eq("school_id", access.school.id)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (existingError) {
      const missing =
        existingError.code === "42P01" || existingError.code === "PGRST205";
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "import_indisponible" },
        { status: missing ? 503 : 500 }
      );
    }
    if (existingBatch) {
      return tenantJson(access, { batch: existingBatch, replayed: true });
    }

    const { data: mappings } = await admin
      .from("import_external_mappings")
      .select("external_id,internal_id")
      .eq("school_id", access.school.id)
      .eq("domain", domain)
      .limit(10000);
    const existing = new Map(
      (mappings ?? []).map((m) => [m.external_id as string, m.internal_id as string])
    );

    const plan = planImport(domain, rows, existing);

    const { data: batch, error: batchError } = await admin
      .from("import_batches")
      .insert({
        school_id: access.school.id,
        domain,
        template_version: plan.template_version,
        idempotency_key: idempotencyKey,
        mode: "dry_run",
        status: "completed",
        counts: plan.counts,
        actor_user_id: access.userId,
      })
      .select("id,domain,mode,status,counts")
      .single();
    if (batchError || !batch) {
      const missing =
        batchError?.code === "42P01" || batchError?.code === "PGRST205";
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "import_indisponible" },
        { status: missing ? 503 : 500 }
      );
    }

    await admin.from("import_row_journal").insert(
      plan.rows.map((row) => ({
        import_batch_id: batch.id,
        row_no: row.row,
        external_id: row.external_id,
        action: row.action,
        error_code: row.error,
      }))
    );

    return tenantJson(
      access,
      {
        batch,
        plan: { counts: plan.counts, template_version: plan.template_version },
        error_report: importErrorReport(plan),
        writes_performed: false,
      },
      { status: 201 }
    );
  } catch {
    return tenantJson(access, { error: "import_indisponible" }, { status: 500 });
  }
}
