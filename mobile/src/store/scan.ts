/**
 * Store du scanner mobile : orchestration du pointage et file hors ligne chiffrée.
 * Les écritures locales sont sérialisées afin qu'une synchronisation ne puisse
 * pas écraser un scan ajouté en parallèle.
 * Les données sont chiffrées au repos (AES-GCM), clé dans SecureStore.
 */

import {
  dejaEnAttente,
  nouvelleEntree,
  nombreEnAttente,
  nombreEnAttenteAvecCours,
  resumeFile,
  synchroniser,
  type FileItem,
  type FileStore,
  type QueueOrigin,
} from "../lib/queue";
import type { ScanEtat } from "../lib/scanStatus";
import { identiteScannerCourante, pointer, rejouerPointage } from "../services/api";
import { createEncryptedFileStore, clearUserEncryptedData, EncryptedFileStore } from "../services/encryptedQueue";

export type LocalItem = FileItem;
export type ResumeLocal = ReturnType<typeof resumeFile> & { derniereSynchronisation: string | null };

const SYNC_KEY = "vc.mobile.sync.v1";

let mutationTail: Promise<void> = Promise.resolve();
let currentStore: FileStore | null = null;
let currentOrigin: QueueOrigin | null = null;

function serialiserMutation<T>(work: () => Promise<T>): Promise<T> {
  const result = mutationTail.then(work, work);
  mutationTail = result.then(() => undefined, () => undefined);
  return result;
}

const uid = () =>
  "m-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);

/**
 * Obtient ou crée le magasin de file pour l'origine courante.
 * Crée un nouveau magasin chiffré si l'origine a changé.
 */
async function getStore(): Promise<FileStore> {
  const origin = await identiteScannerCourante();

  // Si l'origine a changé, créer un nouveau magasin isolé
  if (currentStore && currentOrigin &&
      origin &&
      origin.userId === currentOrigin.userId &&
      origin.schoolSlug === currentOrigin.schoolSlug) {
    return currentStore;
  }

  // Origine différente (ou première utilisation) : nouveau magasin isolé
  currentOrigin = origin;
  currentStore = createEncryptedFileStore(origin ?? undefined);
  return currentStore;
}

/**
 * Force la réinitialisation du magasin (changement de compte/établissement).
 * Appelé explicitement lors de la déconnexion ou changement d'utilisateur.
 */
export async function resetStoreForNewOrigin(): Promise<void> {
  // Ne pas supprimer les données de l'ancien utilisateur ici
  // Elles restent isolées et accessibles si l'utilisateur revient
  currentStore = null;
  currentOrigin = null;
  // Le prochain appel à getStore() créera un nouveau magasin pour la nouvelle origine
}

/**
 * Supprime complètement les données chiffrées d'un utilisateur (RGPD, suppression compte).
 * À appeler explicitement avec confirmation utilisateur.
 */
export async function purgeUserData(origin: QueueOrigin): Promise<void> {
  await clearUserEncryptedData(origin);
  // Aussi nettoyer le stockage legacy si présent
  if (currentStore instanceof EncryptedFileStore) {
    await currentStore.clearLegacyStorage();
  }
}

/**
 * Vérifie si une migration legacy est en attente pour l'origine courante.
 */
export async function hasPendingLegacyMigration(): Promise<boolean> {
  const store = await getStore();
  if (store instanceof EncryptedFileStore) {
    return await store.hasLegacyData();
  }
  return false;
}

/**
 * Valide et finalise la migration legacy (supprime l'ancien stockage en clair).
 * À appeler après vérification manuelle de l'intégrité des données migrées.
 */
export async function confirmLegacyMigration(): Promise<void> {
  const store = await getStore();
  if (store instanceof EncryptedFileStore) {
    await store.clearLegacyStorage();
  }
}

export async function mettreEnAttente(
  codeQr: string,
  selection?: { coursId: string; coursNom: string; salle?: string }
): Promise<ScanEtat> {
  return serialiserMutation(async () => {
    const origin = await identiteScannerCourante();
    if (!origin) return { kind: "session_expiree" };
    const store = await getStore();
    const items = await store.load();
    const sameOrigin = (item: FileItem) =>
      item.origin?.userId === origin.userId &&
      item.origin?.schoolSlug === origin.schoolSlug;
    const coursId = selection?.coursId ?? "";
    if (dejaEnAttente(items.filter(sameOrigin), codeQr, coursId || undefined)) {
      return { kind: "deja_en_attente" };
    }

    const entry: FileItem = {
      ...nouvelleEntree(uid(), {
        code_qr: codeQr,
        cours: coursId,
        salle: selection?.salle,
        at: new Date().toISOString(),
      }, origin),
      cours_nom: selection?.coursNom,
    };
    await store.save([...items, entry]);
    emitChange();
    return { kind: "hors_ligne", fileId: entry.id };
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
        const store = await getStore();
        const items = await store.load();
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

        await store.save(unresolved);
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
    const store = await getStore();
    const items = await store.load();
    if (nombreEnAttenteAvecCours(items) === 0) return 0;

    const currentOrigin = await identiteScannerCourante();
    const { items: next, synchronises } = await synchroniser(items, rejouerPointage, currentOrigin);
    await store.save(next);
    // Mettre à jour la date de dernière sync (stockée en clair, non sensible)
    // On utilise une clé séparée par origine pour l'isolation
    const syncKey = currentOrigin
      ? `${SYNC_KEY}.${currentOrigin.userId}.${currentOrigin.schoolSlug}`
      : SYNC_KEY;
    // Import dynamique AsyncStorage
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    await AsyncStorage.setItem(syncKey, new Date().toISOString());
    emitChange();
    return synchronises;
  });
}

export async function enAttente(): Promise<number> {
  const store = await getStore();
  return nombreEnAttente(await store.load());
}

export async function enAttenteAvecCours(): Promise<number> {
  const store = await getStore();
  return nombreEnAttenteAvecCours(await store.load());
}

export async function resumeLocal(): Promise<ResumeLocal> {
  const store = await getStore();
  const items = await store.load();
  const origin = await identiteScannerCourante();
  const syncKey = origin
    ? `${SYNC_KEY}.${origin.userId}.${origin.schoolSlug}`
    : SYNC_KEY;
  const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
  const derniereSynchronisation = await AsyncStorage.getItem(syncKey);
  return { ...resumeFile(items), derniereSynchronisation };
}

export async function historique(): Promise<FileItem[]> {
  const store = await getStore();
  const items = await store.load();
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