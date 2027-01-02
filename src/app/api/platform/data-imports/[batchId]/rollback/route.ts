import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { isServiceTokenValid } from "@/lib/service-token";
import { rollbackImport } from "@/lib/data-import-execute";

type Context = { params: Promise<{ batchId: string }> };

/** POST rollback : retire uniquement les entités créées par ce lot. */
export async function POST(request: NextRequest, context: Context) {
  if (!isServiceTokenValid(request)) {
    return NextResponse.json({ error: "pont_non_configure_ou_refuse" }, { status: 403 });
  }
  const { batchId } = await context.params;
  try {
    const admin = createSupabaseAdmin();
    const { data: batch, error } = await admin.from("import_batches")
      .select("id,school_id,domain,mode,status").eq("id", batchId).maybeSingle();
    if (error || !batch) return NextResponse.json({ error: "lot_introuvable" }, { status: 404 });
    if (batch.status === "rolled_back") {
      return NextResponse.json({ batch, replayed: true, deleted: 0 });
    }
    if (batch.mode !== "execute") {
      return NextResponse.json({ error: "lot_sans_ecriture" }, { status: 409 });
    }
    const { data: journal } = await admin.from("import_row_journal")
      .select("row_no,external_id,action,internal_id,entity_table")
      .eq("import_batch_id", batchId).eq("action", "create");
    const created = (journal ?? []).map((r: any) => ({
      row: r.row_no, external_id: r.external_id, action: r.action, error: null,
      message: null, internal_id: r.internal_id, table: r.entity_table,
    }));
    const result = await rollbackImport(admin, created);
    await admin.from("import_external_mappings").delete().eq("import_batch_id", batchId);
    await admin.from("import_batches").update({ status: "rolled_back" }).eq("id", batchId);
    return NextResponse.json({ batch: { ...batch, status: "rolled_back" }, ...result });
  } catch {
    return NextResponse.json({ error: "rollback_indisponible" }, { status: 500 });
  }
}
