/**
 * File de pointage chiffrée pour le stockage hors ligne mobile.
 * Utilise AES-GCM avec une clé aléatoire stockée dans SecureStore.
 */

import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseFileItems, type FileItem, type FileStore } from "../lib/queue";
import {
  chiffrerAvecCle,
  dechiffrerAvecCle,
  genererCleChiffrement,
  validerCleChiffrement,
} from "../lib/aesGcm";
import { serialiserMutation } from "../lib/serialMutation";
import { clearScannerIdentity } from "./scannerIdentityStorage";

const ENCRYPTION_KEY_NAME = "vc.mobile.queue.encryption_key.v1";
const QUEUE_STORAGE_KEY = "vc.mobile.queue.encrypted.v1";
const SYNC_STORAGE_KEY = "vc.mobile.sync.encrypted.v1";
const LEGACY_QUEUE_KEY = "vc.mobile.queue.v1";
const LEGACY_ENCRYPTED_QUEUE_KEY = "vc.enc.vc.mobile.queue.v1";

/**
 * Génère une clé de chiffrement aléatoire et la stocke dans SecureStore.
 */
async function generateAndStoreKey(): Promise<string> {
  const key = genererCleChiffrement();
  await SecureStore.setItemAsync(ENCRYPTION_KEY_NAME, key);
  return key;
}

/**
 * Charge ou crée la clé une seule fois par processus. Les erreurs SecureStore et
 * les clés mal formées restent des erreurs : elles ne doivent pas déclencher une
 * nouvelle clé qui rendrait la file existante irrécupérable.
 */
let encryptionKeyPromise: Promise<string> | null = null;

function getEncryptionKey(): Promise<string> {
  if (!encryptionKeyPromise) {
    encryptionKeyPromise = (async () => {
      const key = await SecureStore.getItemAsync(ENCRYPTION_KEY_NAME);
      if (key === null) return generateAndStoreKey();
      validerCleChiffrement(key);
      return key;
    })().catch((error: unknown) => {
      encryptionKeyPromise = null;
      throw error;
    });
  }
  return encryptionKeyPromise;
}

/**
 * Implémentation FileStore qui chiffre les données au repos.
 */
export class EncryptedFileStore implements FileStore {
  private key: string | null = null;
  private initialized = false;

  async initialize(): Promise<void> {
    if (this.initialized) return;
    this.key = await getEncryptionKey();
    this.initialized = true;
  }

  async load(): Promise<FileItem[]> {
    await this.initialize();

    try {
      const encrypted = await AsyncStorage.getItem(QUEUE_STORAGE_KEY);
      if (!encrypted) return [];

      const decrypted = dechiffrerAvecCle(this.key!, encrypted);
      const parsed: unknown = JSON.parse(decrypted);

      const items = parseFileItems(parsed);
      if (!items) throw new Error("Format de queue invalide");
      return items;
    } catch (error) {
      console.error("[EncryptedQueue] Failed to load queue:", error);
      // Never replace an unreadable queue with []: callers must fail closed so
      // a later write cannot overwrite data that may still be recoverable.
      throw new Error("Impossible de déchiffrer la file locale. Données potentiellement corrompues.");
    }
  }

  async save(items: FileItem[]): Promise<void> {
    await this.initialize();

    try {
      const json = JSON.stringify(items);
      const encrypted = chiffrerAvecCle(this.key!, json);
      await AsyncStorage.setItem(QUEUE_STORAGE_KEY, encrypted);
    } catch (error) {
      console.error("[EncryptedQueue] Failed to save queue:", error);
      throw error;
    }
  }

  /**
   * Récupère la clé de chiffrement (pour usage interne par EncryptedSyncStore).
   */
  getKey(): string | null {
    return this.key;
  }

  /**
   * Supprime la clé de chiffrement (révocation).
   * Après cela, les données existantes deviennent indéchiffrables.
   */
  async revokeKey(): Promise<void> {
    encryptionKeyPromise = null;
    this.key = null;
    this.initialized = false;
    await SecureStore.deleteItemAsync(ENCRYPTION_KEY_NAME);

    // Supprimer aussi les données chiffrées
    await AsyncStorage.removeItem(QUEUE_STORAGE_KEY);
  }

  /**
   * Vérifie si une clé de chiffrement existe.
   */
  static async hasKey(): Promise<boolean> {
    try {
      const key = await SecureStore.getItemAsync(ENCRYPTION_KEY_NAME);
      if (key === null) return false;
      validerCleChiffrement(key);
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Migration depuis l'ancien stockage en clair (AsyncStorage) vers le stockage chiffré.
 * À appeler une seule fois au premier lancement après mise à jour.
 */
export async function migrateFromLegacyStore(): Promise<boolean> {
  try {
    const legacyKey = "vc.mobile.queue.v1";
    const legacyData = await AsyncStorage.getItem(legacyKey);

    if (!legacyData) {
      // Pas de données legacy, rien à migrer
      return true;
    }

    // Validate the plaintext source before considering it already migrated;
    // an existing key alone does not prove that the migration completed.
    const parsed: unknown = JSON.parse(legacyData);
    const items = parseFileItems(parsed);
    if (!items) {
      console.warn("[EncryptedQueue] Legacy data format invalid; preserving it for recovery");
      return false;
    }

    // Vérifier si déjà migré (clé de chiffrement existe)
    const hasKey = await EncryptedFileStore.hasKey();
    if (hasKey) {
      // Déjà migré, supprimer l'ancien stockage
      await AsyncStorage.removeItem(legacyKey);
      return true;
    }

    // Initialiser le nouveau stockage chiffré et sauvegarder
    const store = new EncryptedFileStore();
    await store.save(items);

    // Supprimer l'ancien stockage en clair
    await AsyncStorage.removeItem(legacyKey);

    console.warn("[EncryptedQueue] Migration from legacy store completed");
    return true;
  } catch (error) {
    console.error("[EncryptedQueue] Migration failed:", error);
    return false;
  }
}

/**
 * Store pour la date de dernière synchronisation (chiffré).
 */
export class EncryptedSyncStore {
  private static KEY = SYNC_STORAGE_KEY;

  static async get(): Promise<string | null> {
    try {
      const store = new EncryptedFileStore();
      await store.initialize();

      const encrypted = await AsyncStorage.getItem(this.KEY);
      if (!encrypted) return null;

      return dechiffrerAvecCle(store.getKey()!, encrypted);
    } catch {
      return null;
    }
  }

  static async set(value: string): Promise<void> {
    const store = new EncryptedFileStore();
    await store.initialize();

    const encrypted = chiffrerAvecCle(store.getKey()!, value);
    await AsyncStorage.setItem(this.KEY, encrypted);
  }

  static async remove(): Promise<void> {
    await AsyncStorage.removeItem(this.KEY);
  }
}

/** Revoke the local queue key and remove queue and sync metadata on logout. */
export async function purgeEncryptedQueueData(): Promise<void> {
  await serialiserMutation(async () => {
    const store = new EncryptedFileStore();
    const cleanup = await Promise.allSettled([
      store.revokeKey(),
      EncryptedSyncStore.remove(),
      AsyncStorage.multiRemove([LEGACY_QUEUE_KEY, LEGACY_ENCRYPTED_QUEUE_KEY]),
      clearScannerIdentity(),
    ]);
    if (cleanup.some((result) => result.status === "rejected")) {
      throw new Error("Purge des données locales incomplète");
    }
  });
}
