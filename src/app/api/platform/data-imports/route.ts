import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { isServiceTokenValid } from "@/lib/service-token";
import { applyRateLimit } from "@/lib/rate-limit";
import { IMPORT_TEMPLATES, isValidImportIdempotencyKey, planImport, type ImportDomain } from "@/lib/data-import";
import { executeImport, rollbackImport } from "@/lib/data-import-execute";

/**
 * POST /api/platform/data-imports — import IA depuis l'admin Carbone.
 * Jeton de service uniquement. mode dry_run = aperçu, execute = écritures
 * tracées par lot, annulables. Aucune donnée présentée comme importée
 * si l'écriture n'a pas eu lieu.
 */
export async function POST(request: NextRequest) {
  if (!isServiceTokenValid(request)) {
    return NextResponse.json({ error: "pont_non_configure_ou_refuse" }, { status: 403 });
  }
  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "platform:data-imports" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const domain = typeof body.domain === "string" && body.domain in IMPORT_TEMPLATES
    ? (body.domain as ImportDomain) : null;
  const mode = body.mode === "execute" ? "execute" : body.mode === "dry_run" || body.mode === undefined ? "dry_run" : null;
  const idempotencyKey = typeof body.idempotency_key === "string" ? body.idempotency_key : "";
  const rows = Array.isArray(body.rows) ? body.rows.filter(
    (r): r is Record<string, unknown> => Boolean(r) && typeof r === "object" && !Array.isArray(r)) : null;
  if (!domain || !mode || !rows || rows.length < 1 || rows.length > 2000 ||
      !isValidImportIdempotencyKey(idempotencyKey)) {
    return NextResponse.json({ error: "demande_invalide" }, { status: 400 });
  }
  try {
    const admin = createSupabaseAdmin();
    const slug = typeof body.school_slug === "string" ? body.school_slug : "";
    const schoolId = typeof body.school_id === "string" ? body.school_id : "";
    let q = admin.from("schools").select("id,slug,name,is_demo,status");
    q = schoolId ? q.eq("id", schoolId) : q.eq("slug", slug);
    const { data: school, error: schoolError } = await q.maybeSingle();
    if (schoolError || !school) {
      return NextResponse.json({ error: "ecole_introuvable" }, { status: 404 });
    }
    const { data: existingBatch, error: batchLookupError } = await admin
      .from("import_batches").select("id,domain,mode,status,counts")
      .eq("school_id", school.id).eq("idempotency_key", idempotencyKey).maybeSingle();
    if (batchLookupError) {
      const missing = batchLookupError.code === "42P01" || batchLookupError.code === "PGRST205";
      return NextResponse.json(
        { error: missing ? "fonctionnalite_non_deployee" : "import_indisponible" },
        { status: missing ? 503 : 500 });
    }
    if (existingBatch) return NextResponse.json({ batch: existingBatch, replayed: true });
    const { data: mappings } = await admin.from("import_external_mappings")
      .select("external_id,internal_id").eq("school_id", school.id).eq("domain", domain).limit(10000);
    const existing = new Map((mappings ?? []).map((m: any) => [m.external_id, m.internal_id]));

    const result = mode === "execute"
      ? await executeImport(admin, school, domain, rows, existing)
      : (() => { const plan = planImport(domain, rows, existing);
          return { counts: plan.counts, created: [] as any[],
            rows: plan.rows.map((r) => ({ ...r, message: null, internal_id: null, table: null })) }; })();

    const { data: batch, error: batchError } = await admin.from("import_batches").insert({
      school_id: school.id, domain, template_version: IMPORT_TEMPLATES[domain].version,
      idempotency_key: idempotencyKey, mode, status: "completed", counts: result.counts,
      actor_user_id: null,
    }).select("id,domain,mode,status,counts").single();
    if (batchError || !batch) {
      return NextResponse.json({ error: "import_indisponible" }, { status: 500 });
    }
    const journalRows = [...result.rows, ...result.created.filter(
      (c: any) => !result.rows.some((r: any) => r.internal_id === c.internal_id))];
    const { error: journalError } = await admin.from("import_row_journal").insert(journalRows.map((r: any) => ({
      import_batch_id: batch.id, row_no: r.row, external_id: r.external_id,
      action: r.action, error_code: r.error, internal_id: r.internal_id, entity_table: r.table,
    })));
    if (journalError) {
      // Jamais d'écritures orphelines non journalisées : on retire tout.
      if (mode === "execute") await rollbackImport(admin, result.created);
      const missing = journalError.code === "42703" || journalError.code === "42P01";
      return NextResponse.json(
        { error: missing ? "fonctionnalite_non_deployee" : "import_indisponible" },
        { status: missing ? 503 : 500 });
    }
    const createdMappings = result.created.filter((r: any) => r.external_id && !String(r.external_id).startsWith("classe:"));
    if (createdMappings.length) {
      await admin.from("import_external_mappings").insert(createdMappings.map((r: any) => ({
        school_id: school.id, domain, external_id: r.external_id,
        internal_id: r.internal_id, import_batch_id: batch.id,
      })));
    }
    return NextResponse.json({ batch, counts: result.counts, rows: result.rows,
      writes_performed: mode === "execute" }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "import_indisponible" }, { status: 500 });
  }
}
