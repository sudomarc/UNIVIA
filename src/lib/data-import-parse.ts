/**
 * Parsing CSV/XLSX des imports institutionnels (#438), sans dépendance
 * externe. Le parsing ne fait que produire des lignes texte pour le
 * plan dry-run de data-import.ts : aucune écriture métier ici.
 * Garde-fous : taille plafonnée, en-têtes dupliqués refusés, XLSX lu
 * comme archive ZIP bornée (anti zip-bomb), première feuille seulement,
 * valeurs converties en texte (les formules ne sont jamais évaluées).
 */
import { inflateRawSync } from "node:zlib";

export type ParsedImport = {
  headers: string[];
  rows: Record<string, string>[];
  errors: string[];
};

export const MAX_IMPORT_FILE_BYTES = 2_000_000;
const MAX_UNCOMPRESSED_BYTES = 10_000_000;
const MAX_ZIP_ENTRIES = 200;

function normalizeHeader(header: string): string {
  return header.trim().toLowerCase().replace(/\s+/g, "_");
}

function rowsFromGrid(grid: string[][]): ParsedImport {
  const errors: string[] = [];
  const nonEmpty = grid.filter((row) => row.some((cell) => cell.trim() !== ""));
  if (nonEmpty.length === 0) {
    return { headers: [], rows: [], errors: ["fichier_vide"] };
  }
  const headers = nonEmpty[0].map(normalizeHeader);
  if (headers.some((h) => h === "")) errors.push("en_tete_vide");
  if (new Set(headers).size !== headers.length) errors.push("en_tete_duplique");
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < nonEmpty.length; i++) {
    const cells = nonEmpty[i];
    if (cells.length > headers.length) {
      errors.push(`ligne_${i + 1}:trop_de_colonnes`);
      continue;
    }
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      row[header] = (cells[index] ?? "").trim();
    });
    rows.push(row);
  }
  return { headers, rows, errors };
}

/** CSV RFC 4180 : guillemets, délimiteur , ou ; détecté sur l'en-tête, BOM toléré. */
export function parseImportCsv(content: string): ParsedImport {
  const text = content.replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter =
    (firstLine.match(/;/g) ?? []).length > (firstLine.match(/,/g) ?? []).length
      ? ";"
      : ",";
  const grid: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      grid.push(row);
      row = [];
    } else {
      cell += char;
    }
  }
  if (inQuotes) {
    return { headers: [], rows: [], errors: ["guillemet_non_ferme"] };
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    grid.push(row);
  }
  return rowsFromGrid(grid);
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&");
}

type ZipEntry = { name: string; method: number; compressed: Buffer; size: number };

function readZipEntries(buffer: Buffer): ZipEntry[] | null {
  // End of central directory : signature 0x06054b50, cherchée en fin.
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 66000); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = buffer.readUInt16LE(eocd + 10);
  if (count > MAX_ZIP_ENTRIES) return null;
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  let totalUncompressed = 0;
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) return null;
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const size = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    totalUncompressed += size;
    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) return null;
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) return null;
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    entries.push({
      name,
      method,
      compressed: buffer.subarray(dataStart, dataStart + compressedSize),
      size,
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function entryText(entry: ZipEntry): string | null {
  try {
    if (entry.method === 0) return entry.compressed.toString("utf8");
    if (entry.method === 8) {
      return inflateRawSync(entry.compressed, {
        maxOutputLength: MAX_UNCOMPRESSED_BYTES,
      }).toString("utf8");
    }
    return null;
  } catch {
    return null;
  }
}

function columnIndex(cellRef: string): number {
  const letters = /^[A-Z]+/.exec(cellRef)?.[0] ?? "";
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

/**
 * XLSX minimal et sûr : première feuille, chaînes partagées ou inline,
 * nombres en texte, formules jamais évaluées (valeur cachée seulement,
 * absente = cellule vide). Tout le reste est refusé proprement.
 */
export function parseImportXlsx(buffer: Buffer): ParsedImport {
  if (buffer.length > MAX_IMPORT_FILE_BYTES) {
    return { headers: [], rows: [], errors: ["fichier_trop_volumineux"] };
  }
  const entries = readZipEntries(buffer);
  if (!entries) return { headers: [], rows: [], errors: ["xlsx_invalide"] };
  const byName = new Map(entries.map((e) => [e.name, e]));
  const sheetEntry =
    byName.get("xl/worksheets/sheet1.xml") ??
    entries.find((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name));
  if (!sheetEntry) return { headers: [], rows: [], errors: ["xlsx_sans_feuille"] };
  const sheetXml = entryText(sheetEntry);
  if (sheetXml === null) return { headers: [], rows: [], errors: ["xlsx_invalide"] };

  const sharedStrings: string[] = [];
  const sharedEntry = byName.get("xl/sharedStrings.xml");
  if (sharedEntry) {
    const sharedXml = entryText(sharedEntry);
    if (sharedXml === null) return { headers: [], rows: [], errors: ["xlsx_invalide"] };
    for (const si of sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      const parts = [...si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) =>
        decodeXmlEntities(m[1])
      );
      sharedStrings.push(parts.join(""));
    }
  }

  const grid: string[][] = [];
  for (const rowMatch of sheetXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const cellMatch of rowMatch[1].matchAll(
      /<c\s+r="([A-Z]+\d+)"([^>]*)>([\s\S]*?)<\/c>|<c\s+r="([A-Z]+\d+)"([^>]*)\/>/g
    )) {
      const ref = cellMatch[1] ?? cellMatch[4];
      const attrs = cellMatch[2] ?? cellMatch[5] ?? "";
      const inner = cellMatch[3] ?? "";
      const index = columnIndex(ref);
      const type = /t="([^"]+)"/.exec(attrs)?.[1] ?? "n";
      let value = "";
      if (type === "inlineStr") {
        value = [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)]
          .map((m) => decodeXmlEntities(m[1]))
          .join("");
      } else {
        const raw = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "";
        value =
          type === "s"
            ? (sharedStrings[Number(raw)] ?? "")
            : decodeXmlEntities(raw);
      }
      while (cells.length <= index) cells.push("");
      cells[index] = value;
    }
    grid.push(cells);
  }
  return rowsFromGrid(grid);
}

/** Mapping de colonnes source -> cible du modèle, appliqué avant le plan. */
export function applyColumnMapping(
  rows: readonly Record<string, string>[],
  mapping: Record<string, string>
): Record<string, string>[] {
  return rows.map((row) => {
    const mapped: Record<string, string> = {};
    for (const [key, value] of Object.entries(row)) {
      mapped[mapping[key] ?? key] = value;
    }
    return mapped;
  });
}
