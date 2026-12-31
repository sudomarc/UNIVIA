/**
 * Store du scanner mobile : orchestration du pointage et file hors ligne.
 * Les écritures locales sont sérialisées afin qu'une synchronisation ne puisse
 * pas écraser un scan ajouté en parallèle.
 * La file est chiffrée au repos avec AES-GCM (clé dans SecureStore).
 */

import {
  ajouterEntree,
  dejaEnAttente,
  nouvelleEntree,
  nombreEnAttente,
  nombreEnAttenteAvecCours,
  resumeFile,
  synchroniser,
  verifierSanteStockage,
  type FileItem,
  type FileStore,
} from "../lib/queue";
import type { ScanEtat } from "../lib/scanStatus";
import { identiteScannerCourante, pointer, rejouerPointage } from "../services/api";
import {
  EncryptedFileStore,
  EncryptedSyncStore,
  migrateFromLegacyStore,
  purgeEncryptedQueueData,
} from "../services/encryptedQueue";

export type LocalItem = FileItem;
export type ResumeLocal = ReturnType<typeof resumeFile> & { derniereSynchronisation: string | null };

// Initialisation de la migration au chargement du module
let migrationPromise: Promise<boolean> | null = null;
async function ensureMigration(): Promise<void> {
  if (!migrationPromise) {
    migrationPromise = migrateFromLegacyStore().catch((err) => {
      console.error("[ScanStore] Migration failed:", err);
      return false;
    });
  }

  const migrated = await migrationPromise;
  if (!migrated) {
    // Do not continue with an apparently empty encrypted store: a later save
    // could otherwise replace the legacy queue that failed to migrate.
    migrationPromise = null;
    throw new Error("Migration de la file locale impossible. Les données existantes sont conservées.");
  }
}

const encryptedStore: FileStore = {
  async load() {
    await ensureMigration();
    const store = new EncryptedFileStore();
    // Preserve read/decryption errors. Returning [] here could cause the next
    // enqueue to overwrite the existing encrypted payload with a new queue.
    return store.load();
  },
  async save(items) {
    await ensureMigration();
    const store = new EncryptedFileStore();
    await store.save(items);
  },
};

let mutationTail: Promise<void> = Promise.resolve();

function serialiserMutation<T>(work: () => Promise<T>): Promise<T> {
  const result = mutationTail.then(work, work);
  mutationTail = result.then(() => undefined, () => undefined);
  return result;
}

const uid = () =>
  "m-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);

export async function mettreEnAttente(
  codeQr: string,
  selection?: { coursId: string; coursNom: string; salle?: string }
): Promise<ScanEtat> {
  return serialiserMutation(async () => {
    await ensureMigration();
    const origin = await identiteScannerCourante();
    if (!origin) return { kind: "session_expiree" };

    const coursId = selection?.coursId ?? "";
    const result = await ajouterEntree(encryptedStore, (items) => {
      const ownItems = items.filter(
        (item) =>
          item.origin?.userId === origin.userId &&
          item.origin?.schoolSlug === origin.schoolSlug
      );
      if (dejaEnAttente(ownItems, codeQr, coursId || undefined)) return null;

      return {
        ...nouvelleEntree(uid(), {
          code_qr: codeQr,
          cours: coursId,
          salle: selection?.salle,
          at: new Date().toISOString(),
        }, origin),
        cours_nom: selection?.coursNom,
      };
    });

    if (!result.entry) return { kind: "deja_en_attente" };
    emitChange();
    return { kind: "hors_ligne", fileId: result.entry.id };
  });
}

export async function enregistrerScan(
  codeQr: string,
  selection?: { coursId: string; coursNom: string; salle?: string }
): Promise<ScanEtat> {
  const etat = await pointer(codeQr, selection);

  if (etat.kind === "hors_ligne" || etat.kind === "erreur_serveur") {
    return mettreEnAttente(codeQr, selection);
  }

  if (etat.kind === "confirmee" || etat.kind === "doublon") {
    try {
      const origin = await identiteScannerCourante();
      if (!origin) return etat;
      await serialiserMutation(async () => {
        await ensureMigration();
        const items = await encryptedStore.load();
        const coursId = selection?.coursId ?? "";
        const courseId = etat.coursId ?? coursId;
        const unresolved = items.map((item) =>
          item.origin?.userId === origin.userId &&
          item.origin?.schoolSlug === origin.schoolSlug &&
          item.etat === "en_attente" && !item.cours && item.code_qr === codeQr.toUpperCase()
            ? {
                ...item,
                cours: courseId,
                cours_nom: etat.cours ?? selection?.coursNom,
                eleve: etat.eleve,
                at: new Date().toISOString(),
                etat: "confirme" as const,
                note: "résolu après validation serveur lors d'un nouveau scan",
              }
            : item
        );
        const alreadyResolved = unresolved.some(
          (item) =>
            item.etat === "confirme" &&
            item.code_qr === codeQr.toUpperCase() &&
            item.cours === courseId
        );

        if (!alreadyResolved && etat.kind === "confirmee") {
          unresolved.push({
            ...nouvelleEntree(uid(), {
              code_qr: codeQr,
              cours: courseId,
              salle: selection?.salle,
              at: new Date().toISOString(),
            }, origin),
            etat: "confirme",
            eleve: etat.eleve,
            cours_nom: etat.cours ?? selection?.coursNom,
          });
        }

        await encryptedStore.save(unresolved);
        emitChange();
      });
    } catch {
      // La réponse serveur reste autoritaire même si l'historique secondaire
      // de l'appareil n'a pas pu être actualisé.
    }
  }

  return etat;
}

export async function synchroniserFile(): Promise<number> {
  return serialiserMutation(async () => {
    await ensureMigration();
    const items = await encryptedStore.load();
    if (nombreEnAttenteAvecCours(items) === 0) return 0;

    const currentOrigin = await identiteScannerCourante();
    const { items: next, synchronises } = await synchroniser(items, rejouerPointage, currentOrigin);
    await encryptedStore.save(next);
    await EncryptedSyncStore.set(new Date().toISOString());
    emitChange();
    return synchronises;
  });
}

export async function enAttente(): Promise<number> {
  await ensureMigration();
  return nombreEnAttente(await encryptedStore.load());
}

export async function enAttenteAvecCours(): Promise<number> {
  await ensureMigration();
  return nombreEnAttenteAvecCours(await encryptedStore.load());
}

export async function resumeLocal(): Promise<ResumeLocal> {
  await ensureMigration();
  const items = await encryptedStore.load();
  const derniereSynchronisation = await EncryptedSyncStore.get();
  return { ...resumeFile(items), derniereSynchronisation };
}

export async function historique(): Promise<FileItem[]> {
  await ensureMigration();
  const items = await encryptedStore.load();
  return items.slice().reverse().slice(0, 20);
}

const listeners = new Set<() => void>();

function emitChange() {
  listeners.forEach((listener) => listener());
}

export function onFileChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Révoque la clé de chiffrement et supprime toutes les données locales.
 * À utiliser lors de la déconnexion complète ou réinitialisation de l'appareil.
 */
export async function clearAllLocalData(): Promise<void> {
  await serialiserMutation(async () => {
    await purgeEncryptedQueueData();
    emitChange();
  });
}

/**
 * Vérifie si le stockage chiffré est initialisé et accessible.
 */
export async function isStorageHealthy(): Promise<boolean> {
  try {
    await ensureMigration();
  } catch {
    return false;
  }
  const store = new EncryptedFileStore();
  return verifierSanteStockage(() => store.load());
}
