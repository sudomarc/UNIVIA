/**
 * Exécution réelle des imports (tranche 1 import IA).
 * Écrit uniquement les domaines au modèle simple et sûr ; les autres
 * lignes ressortent en conflit explicite, jamais en faux succès.
 * Le client Supabase est injecté pour être testable sans production.
 */
import { planImport, importErrorMessage, type ImportDomain } from "./data-import.ts";

export type ImportDb = {
  from: (table: string) => any;
};

export type ExecutedRow = {
  row: number;
  external_id: string | null;
  action: string;
  error: string | null;
  message: string | null;
  internal_id: string | null;
  table: string | null;
};

const txt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

async function findOrCreateClass(db: ImportDb, school: any, name: string, created: ExecutedRow[], rowNo: number) {
  const { data: existing } = await db.from("classes").select("id,nom")
    .eq("school_id", school.id).ilike("nom", name).is("archived_at", null).maybeSingle();
  if (existing) return existing.id as string;
  const { data, error } = await db.from("classes").insert({
    school_id: school.id, nom: name, niveau: null, option: null, departement: null,
    is_demo: school.is_demo ?? false,
  }).select("id").single();
  if (error || !data) return null;
  created.push({ row: rowNo, external_id: "classe:" + name, action: "create", error: null,
    message: "Classe créée : " + name, internal_id: data.id, table: "classes" });
  return data.id as string;
}

export async function executeImport(
  db: ImportDb,
  school: { id: string; is_demo?: boolean },
  domain: ImportDomain,
  rows: readonly Record<string, unknown>[],
  existingMappings: ReadonlyMap<string, string>
): Promise<{ counts: Record<string, number>; rows: ExecutedRow[]; created: ExecutedRow[] }> {
  const plan = planImport(domain, rows, existingMappings);
  const out: ExecutedRow[] = [];
  const created: ExecutedRow[] = [];
  for (const p of plan.rows) {
    const row = rows[p.row - 1] ?? {};
    if (p.action !== "create") {
      out.push({ ...p, message: importErrorMessage(p.error), internal_id: null, table: null });
      continue;
    }
    let table: string | null = null;
    let payload: Record<string, unknown> | null = null;
    let conflict: string | null = null;
    if (domain === "groups") {
      table = "classes";
      payload = { school_id: school.id, nom: txt(row.nom), niveau: txt(row.niveau),
        option: null, departement: null, is_demo: school.is_demo ?? false };
    } else if (domain === "students") {
      const className = txt(row.classe) ?? txt(row.classe_external_id);
      const classeId = className ? await findOrCreateClass(db, school, className, created, p.row) : null;
      if (!classeId) conflict = "classe_introuvable";
      else {
        table = "students";
        payload = { school_id: school.id, nom: txt(row.nom), prenom: txt(row.prenom),
          classe_id: classeId, email: txt(row.email)?.toLowerCase() ?? null,
          telephone: txt(row.telephone), is_demo: school.is_demo ?? false };
      }
    } else if (domain === "staff") {
      table = "teachers";
      payload = { school_id: school.id, nom: txt(row.nom), prenom: txt(row.prenom),
        email: txt(row.email)?.toLowerCase() ?? null, telephone: txt(row.telephone),
        hourly_rate_gnf: null, is_demo: school.is_demo ?? false };
    } else if (domain === "courses") {
      const className = txt(row.classe) ?? txt(row.groupe_external_id);
      const classeId = className ? await findOrCreateClass(db, school, className, created, p.row) : null;
      table = "courses";
      payload = { school_id: school.id, nom: txt(row.nom), classe_id: classeId,
        jour_semaine: null, heure_debut: null, heure_fin: null, salle: null,
        enseignant: txt(row.enseignant), teacher_id: null, is_demo: school.is_demo ?? false };
    } else if (domain === "programs") conflict = "programme_prerequis_manquants";
    else if (domain === "guardians") conflict = "parent_compte_requis";
    else if (domain === "grades") conflict = "note_rapprochement_requis";
    else if (domain === "enrollments") conflict = "inscription_prerequis_manquants";

    if (conflict || !table || !payload) {
      out.push({ row: p.row, external_id: p.external_id, action: "conflict",
        error: conflict, message: importErrorMessage(conflict), internal_id: null, table: null });
      continue;
    }
    const { data, error } = await db.from(table).insert(payload).select("id").single();
    if (error || !data) {
      out.push({ row: p.row, external_id: p.external_id, action: "error",
        error: "ecriture_refusee", message: importErrorMessage("ecriture_refusee"),
        internal_id: null, table: null });
      continue;
    }
    const done: ExecutedRow = { row: p.row, external_id: p.external_id, action: "create",
      error: null, message: null, internal_id: data.id, table };
    out.push(done); created.push(done);
  }
  const counts: Record<string, number> = { create: 0, skip_existing: 0, conflict: 0, error: 0 };
  for (const r of out) counts[r.action] = (counts[r.action] ?? 0) + 1;
  return { counts, rows: out, created };
}

/** Rollback : supprime uniquement les entités créées par le lot, ordre inverse. */
export async function rollbackImport(db: ImportDb, created: readonly ExecutedRow[]) {
  let deleted = 0; const failures: string[] = [];
  for (const item of [...created].reverse()) {
    if (!item.table || !item.internal_id) continue;
    const { error } = await db.from(item.table).delete().eq("id", item.internal_id);
    if (error) failures.push(item.table + ":" + item.internal_id);
    else deleted += 1;
  }
  return { deleted, failures };
}
