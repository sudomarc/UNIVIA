import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  nouvelleEntree,
  dejaEnAttente,
  ajouterConfirmationLocale,
  ajouterEntree,
  parseFileItems,
  verifierSanteStockage,
  nombreEnAttente,
  nombreEnAttenteAvecCours,
  resumeFile,
  synchroniser,
  estRejetDefinitif,
  type FileItem,
  type FileStore,
} from "../src/lib/queue.ts";

function storeVirtuel(initial: FileItem[] = []): { store: FileStore; items: FileItem[] } {
  const items = initial;
  return {
    items,
    store: {
      async load() { return items.slice(); },
      async save(next) { items.length = 0; items.push(...next); },
    },
  };
}

const scan = { code_qr: "vc-001", cours: "co-1", salle: "B12", at: "2026-11-14T08:05:00Z" };
const origin = { userId: "11111111-1111-4111-8111-111111111111", schoolSlug: "universite-alpha" };
const otherOrigin = { userId: "22222222-2222-4222-8222-222222222222", schoolSlug: "institut-beta" };

function readScanStoreSource(): string {
  for (const path of ["src/store/scan.ts", "mobile/src/store/scan.ts"]) {
    try {
      return readFileSync(path, "utf8");
    } catch {
      // The test runs from the mobile package in CI and may run from the repo root locally.
    }
  }
  throw new Error("Unable to locate mobile/src/store/scan.ts");
}

function readEncryptedQueueSource(): string {
  for (const path of ["src/services/encryptedQueue.ts", "mobile/src/services/encryptedQueue.ts"]) {
    try {
      return readFileSync(path, "utf8");
    } catch {
      // The test runs from the mobile package in CI and may run from the repo root locally.
    }
  }
  throw new Error("Unable to locate mobile/src/services/encryptedQueue.ts");
}

test("nouvelleEntree normalise le QR et démarre en attente", () => {
  const entry = nouvelleEntree("id-1", scan, origin);
  assert.equal(entry.code_qr, "VC-001");
  assert.equal(entry.etat, "en_attente");
});

test("dejaEnAttente empêche les doublons locaux par code et cours", () => {
  const entry = nouvelleEntree("id-1", scan);
  assert.ok(dejaEnAttente([entry], "vc-001", "co-1"));
  assert.ok(!dejaEnAttente([entry], "vc-002", "co-1"));
  assert.ok(!dejaEnAttente([entry], "vc-001", "co-2"));
  assert.ok(!dejaEnAttente([{ ...entry, etat: "confirme" }], "vc-001", "co-1"));
});

test("a confirmed rescan does not silently resolve an older scan without a course", () => {
  const unresolved = nouvelleEntree("offline-1", {
    code_qr: "VC-001",
    cours: "",
    at: "2026-11-14T08:05:00Z",
  }, origin);
  const confirmed = {
    ...nouvelleEntree("online-2", {
      code_qr: "VC-001",
      cours: "course-2",
      at: "2026-11-14T09:10:00Z",
    }, origin),
    origin,
    etat: "confirme" as const,
  };

  const next = ajouterConfirmationLocale([unresolved], confirmed);

  assert.deepEqual(next[0], unresolved);
  assert.equal(next[0].cours, "");
  assert.equal(next[0].at, "2026-11-14T08:05:00Z");
  assert.deepEqual(next[1], confirmed);
});

test("a confirmed entry from another account cannot suppress this account's history", () => {
  const otherAccountConfirmation = {
    ...nouvelleEntree("other-account", scan, otherOrigin),
    origin: otherOrigin,
    etat: "confirme" as const,
  };
  const currentAccountConfirmation = {
    ...nouvelleEntree("current-account", scan, origin),
    origin,
    etat: "confirme" as const,
  };

  const next = ajouterConfirmationLocale([otherAccountConfirmation], currentAccountConfirmation);

  assert.equal(next.length, 2);
  assert.equal(next[1].origin?.userId, origin.userId);
});

test("the scan store records fresh confirmations without rewriting older pending scans", () => {
  const source = readScanStoreSource();
  const start = source.indexOf("export async function enregistrerScan(");
  const end = source.indexOf("\nexport async function synchroniserFile", start);
  assert.ok(start >= 0 && end > start, "scan recording implementation must exist");
  const implementation = source.slice(start, end);

  assert.match(implementation, /ajouterConfirmationLocale\(items, confirmation\)/);
  assert.ok(
    !implementation.includes('item.etat === "en_attente" && !item.cours'),
    "a successful rescan must not assign its course/result to an older unresolved item"
  );
});

test("résumé distingue les entrées synchronisables des scans sans cours", () => {
  const a = nouvelleEntree("id-1", scan);
  const b = nouvelleEntree("id-2", { ...scan, code_qr: "VC-002", cours: "" }, origin);
  const c = { ...nouvelleEntree("id-3", scan, origin), etat: "confirme" as const };
  const items = [a, b, c];
  assert.equal(nombreEnAttente(items), 2);
  assert.equal(nombreEnAttenteAvecCours(items), 1);
  assert.deepEqual(resumeFile(items), {
    total: 3,
    enAttente: 2,
    synchronisables: 1,
    confirmes: 1,
    rejetes: 0,
    enQuarantaine: 0,
    derniereActivite: scan.at,
  });
});

test("synchroniser : doublon serveur = confirmé", async () => {
  const entry = nouvelleEntree("id-1", scan, origin);
  const result = await synchroniser([entry], async () => "doublon", origin);
  assert.equal(result.synchronises, 1);
  assert.equal(result.items[0].etat, "confirme");
  assert.ok(result.items[0].note?.includes("doublon"));
});

test("synchroniser : rejet définitif reste visible comme rejeté", async () => {
  const entry = nouvelleEntree("id-1", scan, origin);
  const result = await synchroniser([entry], async () => "rejete_definitif", origin);
  assert.equal(result.synchronises, 0);
  assert.equal(result.items[0].etat, "rejete");
});

test("synchroniser : perte réseau conserve l'entrée et arrête la file", async () => {
  const a = nouvelleEntree("id-1", scan, origin);
  const b = nouvelleEntree("id-2", { ...scan, code_qr: "VC-002" }, origin);
  let calls = 0;
  const result = await synchroniser([a, b], async () => { calls++; return "reessayer"; }, origin);
  assert.equal(result.synchronises, 0);
  assert.equal(calls, 1);
  assert.equal(result.items[0].essais, 1);
  assert.equal(result.items[0].etat, "en_attente");
  assert.equal(result.items[1].essais, 0);
});

test("reprise après redémarrage : un accusé perdu est rejoué comme doublon confirmé", async () => {
  const disk: { items: FileItem[] } = { items: [] };
  const durableStore = (): FileStore => ({
    async load() {
      return disk.items.map((item) => ({
        ...item,
        ...(item.origin ? { origin: { ...item.origin } } : {}),
      }));
    },
    async save(items) {
      disk.items = items.map((item) => ({
        ...item,
        ...(item.origin ? { origin: { ...item.origin } } : {}),
      }));
    },
  });

  const original = nouvelleEntree("restart-event-1", scan, origin);
  const beforeShutdown = durableStore();
  await ajouterEntree(beforeShutdown, () => original);

  let serverAccepted = false;
  let replayCalls = 0;
  const replay = async () => {
    replayCalls += 1;
    if (!serverAccepted) {
      serverAccepted = true;
      // Le serveur a enregistré le pointage, mais la réponse s'est perdue.
      return "reessayer" as const;
    }
    return "doublon" as const;
  };

  const firstAttempt = await synchroniser(await beforeShutdown.load(), replay, origin);
  await beforeShutdown.save(firstAttempt.items);
  assert.equal(firstAttempt.items[0]?.etat, "en_attente");
  assert.equal(firstAttempt.items[0]?.essais, 1);
  assert.equal(disk.items.length, 1);

  // Nouveau FileStore = nouveau processus applicatif ; le backing store survit.
  const afterRestart = durableStore();
  const recovered = await synchroniser(await afterRestart.load(), replay, origin);
  await afterRestart.save(recovered.items);
  assert.equal(recovered.synchronises, 1);
  assert.equal(recovered.items[0]?.etat, "confirme");
  assert.match(recovered.items[0]?.note ?? "", /doublon confirmé/);
  assert.equal(disk.items.length, 1);

  const finalReplay = await synchroniser(await afterRestart.load(), replay, origin);
  assert.equal(finalReplay.synchronises, 0);
  assert.equal(replayCalls, 2);
});

test("synchroniser : accès refusé isole le scan et arrête les écritures de la session", async () => {
  const first = nouvelleEntree("id-1", scan, origin);
  const second = nouvelleEntree("id-2", { ...scan, code_qr: "VC-002" }, origin);
  let calls = 0;
  const result = await synchroniser([first, second], async () => {
    calls++;
    return "contexte_invalide";
  }, origin);

  assert.equal(calls, 1);
  assert.equal(result.synchronises, 0);
  assert.equal(result.items[0].etat, "quarantaine");
  assert.match(result.items[0].note ?? "", /autorisation|accès/i);
  assert.equal(result.items[1].etat, "en_attente");
  assert.equal(result.items[1].essais, 0);
});

test("un scan hors ligne sans cours n'est jamais attribué à une séance ultérieure", async () => {
  const unresolved = nouvelleEntree("id-unresolved", {
    code_qr: "VC-UNRESOLVED", cours: "", at: "2026-11-23T08:05:00Z",
  }, origin);
  let calls = 0;
  const result = await synchroniser([unresolved], async () => { calls++; return "confirme"; }, origin);
  assert.equal(calls, 0);
  assert.equal(result.synchronises, 0);
  assert.equal(result.items[0].etat, "en_attente");
});

test("les entrées déjà confirmées ou rejetées ne sont pas rejouées", async () => {
  const confirmed: FileItem = { ...nouvelleEntree("id-1", scan, origin), etat: "confirme" };
  const rejected: FileItem = { ...nouvelleEntree("id-2", scan, origin), etat: "rejete" };
  const pending = nouvelleEntree("id-3", { ...scan, code_qr: "VC-003" }, origin);
  let calls = 0;
  const result = await synchroniser([confirmed, rejected, pending], async () => {
    calls++;
    return "confirme";
  }, origin);
  assert.equal(calls, 1);
  assert.equal(result.synchronises, 1);
});

test("estRejetDefinitif : seul qr_invalide est définitif", () => {
  assert.ok(estRejetDefinitif("qr_invalide"));
  assert.ok(!estRejetDefinitif("cours_pas_actif"));
  assert.ok(!estRejetDefinitif("pas_de_cours"));
  assert.ok(!estRejetDefinitif("salle_invalide"));
  assert.ok(!estRejetDefinitif("doublon"));
  assert.ok(!estRejetDefinitif(undefined));
});

test("FileStore virtuel conserve les entrées", async () => {
  const store = storeVirtuel();
  await store.store.save([nouvelleEntree("id-1", scan, origin)]);
  assert.equal((await store.store.load())[0].id, "id-1");
});

test("parseFileItems preserves valid current and legacy queue entries", () => {
  const current = nouvelleEntree("id-1", scan, origin);
  const legacy = nouvelleEntree("legacy-1", scan);

  assert.deepEqual(parseFileItems([current, legacy]), [current, legacy]);
});

test("parseFileItems rejects malformed entries instead of silently accepting a partial queue", () => {
  const entry = nouvelleEntree("id-1", scan, origin);

  assert.equal(parseFileItems(null), null);
  assert.equal(parseFileItems({ items: [entry] }), null);
  assert.equal(parseFileItems([entry, { ...entry, etat: "unknown" }]), null);
  assert.equal(parseFileItems([{ ...entry, essais: -1 }]), null);
  assert.equal(parseFileItems([{ ...entry, origin: { userId: origin.userId } }]), null);
});

test("encrypted queue and legacy migration validate entries and preserve malformed legacy data", () => {
  const source = readEncryptedQueueSource();
  assert.match(source, /const items = parseFileItems\(parsed\);\s*if \(!items\) throw new Error\("Format de queue invalide"\)/);

  const migrationStart = source.indexOf("export async function migrateFromLegacyStore()");
  const migrationEnd = source.indexOf("/**\n * Store pour la date de dernière synchronisation", migrationStart);
  assert.ok(migrationStart >= 0 && migrationEnd > migrationStart, "legacy migration must exist");
  const migration = source.slice(migrationStart, migrationEnd);
  const validation = migration.indexOf("const items = parseFileItems(parsed)");
  const invalidGuard = migration.indexOf("if (!items)", validation);
  const keyCheck = migration.indexOf("EncryptedFileStore.hasKey()");
  const removal = migration.indexOf("removeItem(legacyKey)", invalidGuard);

  assert.ok(validation >= 0 && invalidGuard > validation);
  assert.ok(keyCheck > invalidGuard, "a stored key does not bypass legacy-data validation");
  assert.ok(removal > invalidGuard, "legacy data is removed only after it has passed validation");
  assert.match(migration.slice(invalidGuard, removal), /preserving it for recovery/);
  assert.match(migration.slice(invalidGuard, removal), /return false/);
});

test("les anciens éléments sans origine sont isolés sans tentative de replay", async () => {
  const legacy = nouvelleEntree("legacy", scan);
  let calls = 0;
  const result = await synchroniser([legacy], async () => { calls++; return "confirme"; }, origin);
  assert.equal(calls, 0);
  assert.equal(result.synchronises, 0);
  assert.equal(result.items[0].etat, "quarantaine");
  assert.match(result.items[0].note ?? "", /origine.*inconnue/i);
});

test("un scan d'un autre compte ou établissement est isolé et conservé", async () => {
  const foreign = nouvelleEntree("foreign", scan, otherOrigin);
  let calls = 0;
  const result = await synchroniser([foreign], async () => { calls++; return "confirme"; }, origin);
  assert.equal(calls, 0);
  assert.equal(result.items[0].etat, "quarantaine");
  assert.equal(result.items[0].origin?.schoolSlug, "institut-beta");
  assert.equal(result.items[0].origin?.userId, otherOrigin.userId);
});

test("sans identité serveur courante, les scans liés restent en attente et ne sont pas rejoués", async () => {
  const entry = nouvelleEntree("uncertain", scan, origin);
  let calls = 0;
  const result = await synchroniser([entry], async () => { calls++; return "confirme"; }, null);
  assert.equal(calls, 0);
  assert.equal(result.items[0].etat, "en_attente");
});

test("ajouterEntree append only after a successful read", async () => {
  const store = storeVirtuel();
  const first = nouvelleEntree("first", scan, origin);
  const second = nouvelleEntree("second", { ...scan, code_qr: "vc-002" }, origin);

  const result = await ajouterEntree(store.store, () => first);
  assert.equal(result.entry?.id, "first");
  assert.deepEqual(store.items, [first]);

  await ajouterEntree(store.store, () => second);
  assert.deepEqual(store.items, [first, second]);
});

test("ajouterEntree never saves an empty replacement when reading the queue fails", async () => {
  const readError = new Error("Impossible de déchiffrer la file locale");
  let saveCalls = 0;
  const unreadableStore: FileStore = {
    async load() {
      throw readError;
    },
    async save() {
      saveCalls++;
    },
  };

  await assert.rejects(
    ajouterEntree(unreadableStore, () => nouvelleEntree("replacement", scan, origin)),
    (error: unknown) => error === readError
  );
  assert.equal(saveCalls, 0);
});

test("the encrypted scanner adapter propagates read failures and migration failures", () => {
  const source = readScanStoreSource();
  const adapterStart = source.indexOf("const encryptedStore: FileStore = {");
  const adapterEnd = source.indexOf("};", adapterStart);
  assert.ok(adapterStart >= 0 && adapterEnd > adapterStart, "encrypted FileStore adapter must exist");

  const adapter = source.slice(adapterStart, adapterEnd);
  const loadStart = adapter.indexOf("async load()");
  const saveStart = adapter.indexOf("async save", loadStart);
  assert.ok(loadStart >= 0 && saveStart > loadStart, "encrypted FileStore load method must exist");
  const load = adapter.slice(loadStart, saveStart);
  assert.ok(load.includes("await ensureMigration()"));
  assert.ok(load.includes("return store.load()"));
  assert.ok(!load.includes("catch"), "read errors must not be converted to an empty queue");

  const migrationStart = source.indexOf("async function ensureMigration(): Promise<void> {");
  const newline = String.fromCharCode(10);
  const migrationEnd = source.indexOf("}" + newline + newline + "const encryptedStore", migrationStart);
  assert.ok(migrationStart >= 0 && migrationEnd > migrationStart, "migration guard must exist");
  const migration = source.slice(migrationStart, migrationEnd);
  assert.ok(migration.includes("if (!migrated)"));
  assert.ok(migration.includes("throw new Error"));
});


test("verifierSanteStockage returns false when reading or decrypting the queue fails", async () => {
  assert.equal(await verifierSanteStockage(async () => undefined), true);
  assert.equal(
    await verifierSanteStockage(async () => {
      throw new Error("Impossible de déchiffrer la file locale");
    }),
    false
  );
});

test("the scanner storage health check reads the encrypted queue", () => {
  const source = readScanStoreSource();
  const start = source.indexOf("export async function isStorageHealthy()");
  const end = source.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start, "storage health check must exist");
  const implementation = source.slice(start, end);
  assert.ok(implementation.includes("verifierSanteStockage"));
  assert.ok(implementation.includes("() => store.load()"));
});
