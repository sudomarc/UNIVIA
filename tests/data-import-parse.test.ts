import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import {
  applyColumnMapping,
  parseImportCsv,
  parseImportXlsx,
} from "../src/lib/data-import-parse.ts";
import { planImport } from "../src/lib/data-import.ts";

/**
 * #438 — parsing CSV/XLSX réel vers le même plan dry-run : guillemets,
 * délimiteurs, chaînes partagées/inline, doublons expliqués, aucune
 * écriture, formules jamais évaluées.
 */

test("CSV semicolon, quotes, BOM and CRLF parse to template rows", () => {
  const csv =
    "\uFEFFexternal_id;nom;prenom\r\n" +
    'ETU-1;"Ndiaye; Awa";Awa\r\n' +
    'ETU-2;"Diop ""Baba""";Baba\r\n';
  const parsed = parseImportCsv(csv);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].nom, "Ndiaye; Awa");
  assert.equal(parsed.rows[1].nom, 'Diop "Baba"');
  const plan = planImport("students", parsed.rows, new Map());
  assert.equal(plan.counts.create, 2);
});

test("CSV comma, duplicate headers and unclosed quotes are refused cleanly", () => {
  const ok = parseImportCsv("external_id,nom\nETU-1,Ndiaye\n");
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.rows[0].external_id, "ETU-1");
  assert.ok(parseImportCsv("external_id,external_id\nA,B\n").errors.includes("en_tete_duplique"));
  assert.deepEqual(parseImportCsv('external_id,nom\nETU-1,"Ndiaye\n').errors, [
    "guillemet_non_ferme",
  ]);
  assert.deepEqual(parseImportCsv("").errors, ["fichier_vide"]);
});

test("column mapping renames source headers before planning", () => {
  const parsed = parseImportCsv("matricule;nom_complet\nETU-1;Ndiaye\n");
  const mapped = applyColumnMapping(parsed.rows, {
    matricule: "external_id",
    nom_complet: "nom",
  });
  const plan = planImport("students", mapped, new Map([["ETU-1", "uuid-1"]]));
  assert.equal(plan.counts.skip_existing, 1);
});

/** Archive ZIP minimale (méthode 0 ou 8) pour fabriquer un XLSX de test. */
function zipBuffer(files: { name: string; content: string; deflate?: boolean }[]): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const raw = Buffer.from(file.content, "utf8");
    const data = file.deflate ? deflateRawSync(raw) : raw;
    const method = file.deflate ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    chunks.push(local, name, data);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += 30 + name.length + data.length;
  }
  const centralSize = central.reduce((sum, c) => sum + c.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...central, eocd]);
}

function xlsxFixture(): Buffer {
  const shared =
    '<?xml version="1.0"?><sst>' +
    "<si><t>external_id</t></si><si><t>nom</t></si>" +
    "<si><t>ETU-1</t></si><si><t>Ndiaye &amp; Fils</t></si></sst>";
  const sheet =
    '<?xml version="1.0"?><worksheet><sheetData>' +
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
    '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c></row>' +
    '<row r="3"><c r="A3" t="inlineStr"><is><t>ETU-2</t></is></c>' +
    '<c r="B3" t="inlineStr"><is><t>Diop</t></is></c></row>' +
    "</sheetData></worksheet>";
  return zipBuffer([
    { name: "xl/sharedStrings.xml", content: shared, deflate: true },
    { name: "xl/worksheets/sheet1.xml", content: sheet, deflate: true },
  ]);
}

test("XLSX shared/inline strings parse to the same dry-run plan", () => {
  const parsed = parseImportXlsx(xlsxFixture());
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].nom, "Ndiaye & Fils");
  assert.equal(parsed.rows[1].external_id, "ETU-2");
  const plan = planImport("students", parsed.rows, new Map());
  assert.equal(plan.counts.create, 2);
});

test("invalid XLSX and duplicates are explained, never silently overwritten", () => {
  assert.deepEqual(parseImportXlsx(Buffer.from("pas un zip")).errors, ["xlsx_invalide"]);
  const parsed = parseImportCsv("external_id;nom\nETU-1;A\nETU-1;B\n");
  const plan = planImport("students", parsed.rows, new Map());
  assert.equal(plan.counts.create, 1);
  assert.equal(plan.counts.conflict, 1);
  assert.equal(plan.rows[1].error, "doublon_dans_fichier");
});

test("route accepts file content and keeps real execution refused", () => {
  const route = readFileSync(
    "src/app/api/schools/[slug]/data-imports/route.ts",
    "utf8"
  );
  assert.match(route, /parseImportCsv/);
  assert.match(route, /parseImportXlsx/);
  assert.match(route, /applyColumnMapping/);
  assert.match(route, /execution_requiert_autorisation_et_sauvegarde/);
  assert.match(route, /writes_performed: false/);
});
