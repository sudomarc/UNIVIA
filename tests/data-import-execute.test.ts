import test from "node:test";
import assert from "node:assert/strict";
import { executeImport, rollbackImport } from "../src/lib/data-import-execute.ts";

function mockDb() {
  const tables: Record<string, any[]> = { classes: [], students: [], teachers: [], courses: [] };
  let seq = 0;
  const db = {
    tables,
    from(table: string) {
      const rows = tables[table] ?? (tables[table] = []);
      let filters: Array<(r: any) => boolean> = [];
      const chain: any = {
        select: () => chain,
        eq: (c: string, v: any) => { filters.push((r) => r[c] === v); return chain; },
        ilike: (c: string, v: string) => { filters.push((r) => String(r[c]).toLowerCase() === v.toLowerCase()); return chain; },
        is: (c: string, v: any) => { filters.push((r) => (r[c] ?? null) === v); return chain; },
        maybeSingle: async () => ({ data: rows.find((r) => filters.every((f) => f(r))) ?? null, error: null }),
        insert: (payload: any) => ({
          select: () => ({
            single: async () => {
              const row = { id: "id-" + (++seq), archived_at: null, ...payload };
              rows.push(row); return { data: row, error: null };
            },
          }),
        }),
        delete: () => ({
          eq: async (c: string, v: any) => {
            const i = rows.findIndex((r) => r[c] === v);
            if (i >= 0) rows.splice(i, 1);
            return { error: null };
          },
        }),
      };
      return chain;
    },
  };
  return db;
}
const school = { id: "school-1", is_demo: false };

test("élèves sales : classe créée, doublon conflit, rien écrasé", async () => {
  const db = mockDb();
  const r = await executeImport(db, school, "students", [
    { external_id: "E1", nom: "Diallo", prenom: "Awa", classe: "6e A" },
    { external_id: "E1", nom: "Diallo", prenom: "Awa", classe: "6e A" },
    { external_id: "E2", nom: "Bah", classe: "6e A" },
    { external_id: "E3", nom: "", classe: "6e A" },
  ], new Map());
  assert.equal(db.tables.students.length, 2);
  assert.equal(db.tables.classes.length, 1);
  assert.equal(r.counts.conflict, 1);
  assert.equal(r.counts.error, 1);
  const rb = await rollbackImport(db, r.created);
  assert.equal(rb.deleted, 3);
  assert.equal(db.tables.students.length, 0);
  assert.equal(db.tables.classes.length, 0);
});

test("enseignants et cours créés, idempotence skip_existing", async () => {
  const db = mockDb();
  const t = await executeImport(db, school, "staff", [
    { external_id: "T1", nom: "Camara", prenom: "Moussa", email: "m@exemple.test" },
  ], new Map());
  assert.equal(t.counts.create, 1);
  const again = await executeImport(db, school, "staff", [
    { external_id: "T1", nom: "Camara" },
  ], new Map([["T1", t.created[0].internal_id!]]));
  assert.equal(again.counts.skip_existing, 1);
  assert.equal(db.tables.teachers.length, 1);
  const c = await executeImport(db, school, "courses", [
    { external_id: "C1", nom: "Mathématiques", classe: "6e A" },
  ], new Map());
  assert.equal(c.counts.create, 1);
});

test("parents et notes : conflit explicite, aucun faux succès", async () => {
  const db = mockDb();
  const g = await executeImport(db, school, "guardians", [
    { external_id: "P1", nom: "Diallo", etudiant_external_id: "E1", telephone: "600000000" },
  ], new Map());
  assert.equal(g.counts.conflict, 1);
  assert.match(g.rows[0].message!, /compte parent/);
  const n = await executeImport(db, school, "grades", [
    { external_id: "N1", etudiant_external_id: "E1", matiere: "Maths", note: "15" },
  ], new Map());
  assert.equal(n.counts.conflict, 1);
  assert.match(n.rows[0].message!, /rapprocher/);
});
