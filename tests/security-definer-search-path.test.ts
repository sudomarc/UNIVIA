import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Régression #644 : aucune fonction SECURITY DEFINER ne doit garder un
// search_path non vide à l'issue de la chaîne de migrations. On rejoue
// les migrations dans l'ordre : création (avec sa clause search_path),
// puis les `alter function ... set search_path = ''` de durcissement
// (y compris la boucle dynamique de 20270101000000).

const dir = join(process.cwd(), "supabase", "migrations");
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".sql") && !f.startsWith("_"))
  .sort();

test("toute fonction SECURITY DEFINER finit avec search_path vide", () => {
  const finalPath = new Map<string, { value: string; file: string }>();

  for (const file of files) {
    const sql = readFileSync(join(dir, file), "utf8");

    // Créations de fonctions.
    const createRe =
      /create\s+(?:or\s+replace\s+)?function\s+([\w.]+)\s*\([^)]*\)([\s\S]*?)(?:as\s+\$\$|as\s+\$[a-z]*\$)/gi;
    for (const m of sql.matchAll(createRe)) {
      const [, name, header] = m;
      if (!/security\s+definer/i.test(header)) continue;
      const sp = header.match(/set\s+search_path\s*=\s*('[^']*'|[\w, ]+?)\s*(?:\n|$)/i);
      finalPath.set(name.toLowerCase(), {
        value: sp ? sp[1].trim() : "(absent)",
        file,
      });
    }

    // Durcissement dynamique : boucle to_regprocedure + alter ... ''.
    if (/alter function %s set search_path = %L', fn, ''/.test(sql)) {
      for (const m of sql.matchAll(/to_regprocedure\('([\w.]+)\(/g)) {
        const name = m[1].toLowerCase();
        if (finalPath.has(name)) finalPath.set(name, { value: "''", file });
      }
    }

    // Alter directs.
    for (const m of sql.matchAll(
      /alter\s+function\s+([\w.]+)\s*\([^)]*\)\s+set\s+search_path\s*=\s*('[^']*'|[\w, ]+?)\s*;/gi,
    )) {
      const name = m[1].toLowerCase();
      if (finalPath.has(name)) finalPath.set(name, { value: m[2].trim(), file });
    }
  }

  assert.ok(finalPath.size > 0, "aucune fonction SECURITY DEFINER détectée");
  const offenders = [...finalPath.entries()]
    .filter(([, v]) => v.value !== "''" && v.value !== '""')
    .map(([name, v]) => `${name} : search_path = ${v.value} (${v.file})`);
  assert.deepEqual(offenders, [], `search_path non vide restant :\n${offenders.join("\n")}`);
});
