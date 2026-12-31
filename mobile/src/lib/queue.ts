/**
 * File d'attente hors ligne du scanner mobile — logique pure.
 * Les données en attente ne sont jamais présentées comme des présences validées.
 */

export type QueueOrigin = { userId: string; schoolSlug: string };

export type FileItem = {
  id: string;
  /** Immutable account/tenant that created this local pointage. Missing on legacy entries. */
  origin?: QueueOrigin;
  code_qr: string;
  cours: string;
  salle?: string;
  at: string;
  etat: "en_attente" | "confirme" | "rejete" | "quarantaine";
  note?: string;
  eleve?: string;
  cours_nom?: string;
  essais: number;
};

export type FileStore = {
  load(): Promise<FileItem[]>;
  save(items: FileItem[]): Promise<void>;
};

export type ReplayResult =
  | "confirme"
  | "doublon"
  | "rejete_definitif"
  | "reessayer"
  | "contexte_invalide";

const REJETS_DEFINITIFS = new Set(["qr_invalide"]);

export function nouvelleEntree(
  id: string,
  scan: { code_qr: string; cours: string; salle?: string; at: string },
  origin?: QueueOrigin
): FileItem {
  return {
    id,
    origin,
    code_qr: scan.code_qr.toUpperCase(),
    cours: scan.cours,
    salle: scan.salle,
    at: scan.at,
    etat: "en_attente",
    essais: 0,
  };
}

export function dejaEnAttente(items: FileItem[], codeQr: string, cours?: string): boolean {
  const code = codeQr.toUpperCase();
  return items.some(
    (item) =>
      item.etat === "en_attente" &&
      item.code_qr === code &&
      (!cours || !item.cours || item.cours === cours)
  );
}

/**
 * Add a server-confirmed scan without rewriting unresolved offline entries.
 * The local history is idempotent within the creating account and tenant.
 */
export function ajouterConfirmationLocale(
  items: FileItem[],
  confirmation: FileItem & { origin: QueueOrigin; etat: "confirme" }
): FileItem[] {
  const alreadyRecorded = items.some(
    (item) =>
      item.origin?.userId === confirmation.origin.userId &&
      item.origin.schoolSlug === confirmation.origin.schoolSlug &&
      item.etat === "confirme" &&
      item.code_qr === confirmation.code_qr &&
      item.cours === confirmation.cours
  );

  return alreadyRecorded ? items : [...items, confirmation];
}

export async function mettreAJour(
  store: FileStore,
  transform: (items: FileItem[]) => FileItem[]
): Promise<FileItem[]> {
  const items = transform(await store.load());
  await store.save(items);
  return items;
}

/**
 * Append an item only after the existing queue has been read successfully.
 * A decryption/read failure propagates before save can run; treating an
 * unreadable encrypted queue as [] could otherwise overwrite recoverable data.
 */
export async function ajouterEntree(
  store: FileStore,
  createEntry: (items: FileItem[]) => FileItem | null
): Promise<{ items: FileItem[]; entry: FileItem | null }> {
  const items = await store.load();
  const entry = createEntry(items);
  if (!entry) return { items, entry: null };

  const next = [...items, entry];
  await store.save(next);
  return { items: next, entry };
}

/**
 * Return false when the backing queue cannot be read (for example, after
 * decryption failure). An unreadable queue is never reported as healthy.
 */
export async function verifierSanteStockage(read: () => Promise<unknown>): Promise<boolean> {
  try {
    await read();
    return true;
  } catch {
    return false;
  }
}

export function nombreEnAttente(items: FileItem[]): number {
  return items.filter((item) => item.etat === "en_attente").length;
}

export function nombreEnAttenteAvecCours(items: FileItem[]): number {
  return items.filter((item) => item.etat === "en_attente" && Boolean(item.cours)).length;
}

export function resumeFile(items: FileItem[]) {
  return {
    total: items.length,
    enAttente: nombreEnAttente(items),
    synchronisables: nombreEnAttenteAvecCours(items),
    confirmes: items.filter((item) => item.etat === "confirme").length,
    rejetes: items.filter((item) => item.etat === "rejete").length,
    enQuarantaine: items.filter((item) => item.etat === "quarantaine").length,
    derniereActivite: items.reduce<string | null>(
      (latest, item) => (!latest || item.at > latest ? item.at : latest),
      null
    ),
  };
}

/**
 * Rejoue séquentiellement les éléments qui possèdent déjà un cours attribué.
 * Les scans sans cours restent en attente : aucun cours ne leur est inventé.
 */
export async function synchroniser(
  items: FileItem[],
  replay: (item: FileItem) => Promise<ReplayResult>,
  currentOrigin: QueueOrigin | null
): Promise<{ items: FileItem[]; synchronises: number }> {
  let synchronises = 0;
  let blocked = false;
  const out: FileItem[] = [];

  for (const item of items) {
    if (item.etat !== "en_attente" || blocked) {
      out.push(item);
      continue;
    }

    if (!item.origin) {
      out.push({ ...item, etat: "quarantaine", note: "Origine du compte/établissement inconnue : synchronisation bloquée." });
      continue;
    }
    if (!currentOrigin) {
      out.push(item);
      blocked = true;
      continue;
    }
    if (item.origin.userId !== currentOrigin.userId || item.origin.schoolSlug !== currentOrigin.schoolSlug) {
      out.push({ ...item, etat: "quarantaine", note: "Autre compte ou établissement : pointage isolé, jamais rejoué automatiquement." });
      continue;
    }
    if (!item.cours) {
      out.push(item);
      continue;
    }

    const result = await replay(item);
    if (result === "confirme" || result === "doublon") {
      out.push({
        ...item,
        etat: "confirme",
        note: result === "doublon" ? "doublon confirmé par le serveur" : "",
      });
      synchronises++;
    } else if (result === "rejete_definitif") {
      out.push({ ...item, etat: "rejete" });
    } else if (result === "contexte_invalide") {
      out.push({
        ...item,
        etat: "quarantaine",
        note: "Contexte ou autorisation serveur invalide : pointage isolé, sans nouvelle écriture automatique.",
      });
      blocked = true;
    } else {
      out.push({ ...item, essais: item.essais + 1 });
      blocked = true;
    }
  }

  return { items: out, synchronises };
}

export function estRejetDefinitif(erreur?: string): boolean {
  return REJETS_DEFINITIFS.has(erreur ?? "");
}
