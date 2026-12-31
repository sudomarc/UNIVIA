/**
 * File de pointage chiffrée pour le stockage hors ligne mobile.
 * Utilise AES-GCM avec une clé dérivée stockée dans SecureStore.
 */

import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseFileItems, type FileItem, type FileStore } from "../lib/queue";
import { clearScannerIdentity } from "./scannerIdentityStorage";

const ENCRYPTION_KEY_NAME = "vc.mobile.queue.encryption_key.v1";
const QUEUE_STORAGE_KEY = "vc.mobile.queue.encrypted.v1";
const SYNC_STORAGE_KEY = "vc.mobile.sync.encrypted.v1";

// Taille de l'IV pour AES-GCM
const IV_SIZE = 12;
// Taille du tag d'authentification
const TAG_SIZE = 16;

/**
 * Génère une clé de chiffrement aléatoire et la stocke dans SecureStore.
 */
async function generateAndStoreKey(): Promise<CryptoKey> {
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true, // extractable pour pouvoir la stocker
    ["encrypt", "decrypt"]
  );

  // Exporter la clé au format raw pour la stocker
  const exportedKey = await crypto.subtle.exportKey("raw", key);
  const keyBase64 = btoa(String.fromCharCode(...new Uint8Array(exportedKey)));

  await SecureStore.setItemAsync(ENCRYPTION_KEY_NAME, keyBase64);
  return key;
}

/**
 * Récupère la clé de chiffrement depuis SecureStore.
 */
async function getEncryptionKey(): Promise<CryptoKey | null> {
  try {
    const keyBase64 = await SecureStore.getItemAsync(ENCRYPTION_KEY_NAME);
    if (!keyBase64) return null;

    const keyData = Uint8Array.from(atob(keyBase64), (c) => c.charCodeAt(0));
    return await crypto.subtle.importKey(
      "raw",
      keyData,
      { name: "AES-GCM" },
      false, // pas extractable une fois importée
      ["encrypt", "decrypt"]
    );
  } catch {
    return null;
  }
}

/**
 * Chiffre des données avec AES-GCM.
 */
async function encrypt(key: CryptoKey, data: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_SIZE));
  const encodedData = new TextEncoder().encode(data);

  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encodedData
  );

  // Combiner IV + données chiffrées
  const result = new Uint8Array(IV_SIZE + encrypted.byteLength);
  result.set(iv);
  result.set(new Uint8Array(encrypted), IV_SIZE);

  return btoa(String.fromCharCode(...result));
}

/**
 * Déchiffre des données avec AES-GCM.
 */
async function decrypt(key: CryptoKey, encryptedData: string): Promise<string> {
  const data = Uint8Array.from(atob(encryptedData), (c) => c.charCodeAt(0));

  if (data.length < IV_SIZE + TAG_SIZE) {
    throw new Error("Données chiffrées invalides : trop courtes");
  }

  const iv = data.slice(0, IV_SIZE);
  const ciphertext = data.slice(IV_SIZE);

  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    ciphertext
  );

  return new TextDecoder().decode(decrypted);
}

/**
 * Implémentation FileStore qui chiffre les données au repos.
 */
export class EncryptedFileStore implements FileStore {
  private key: CryptoKey | null = null;
  private initialized = false;

  async initialize(): Promise<void> {
    if (this.initialized) return;

    // Vérifier si Web Crypto API est disponible
    if (typeof crypto === "undefined" || !crypto.subtle) {
      throw new Error("Web Crypto API non disponible sur cette plateforme");
    }

    this.key = await getEncryptionKey();
    if (!this.key) {
      this.key = await generateAndStoreKey();
    }
    this.initialized = true;
  }

  async load(): Promise<FileItem[]> {
    await this.initialize();

    try {
      const encrypted = await AsyncStorage.getItem(QUEUE_STORAGE_KEY);
      if (!encrypted) return [];

      const decrypted = await decrypt(this.key!, encrypted);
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
      const encrypted = await encrypt(this.key!, json);
      await AsyncStorage.setItem(QUEUE_STORAGE_KEY, encrypted);
    } catch (error) {
      console.error("[EncryptedQueue] Failed to save queue:", error);
      throw error;
    }
  }

  /**
   * Récupère la clé de chiffrement (pour usage interne par EncryptedSyncStore).
   */
  getKey(): CryptoKey | null {
    return this.key;
  }

  /**
   * Supprime la clé de chiffrement (révocation).
   * Après cela, les données existantes deviennent indéchiffrables.
   */
  async revokeKey(): Promise<void> {
    await SecureStore.deleteItemAsync(ENCRYPTION_KEY_NAME);
    this.key = null;
    this.initialized = false;

    // Supprimer aussi les données chiffrées
    await AsyncStorage.removeItem(QUEUE_STORAGE_KEY);
  }

  /**
   * Vérifie si une clé de chiffrement existe.
   */
  static async hasKey(): Promise<boolean> {
    try {
      const key = await SecureStore.getItemAsync(ENCRYPTION_KEY_NAME);
      return !!key;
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

      return await decrypt(store.getKey()!, encrypted);
    } catch {
      return null;
    }
  }

  static async set(value: string): Promise<void> {
    const store = new EncryptedFileStore();
    await store.initialize();

    const encrypted = await encrypt(store.getKey()!, value);
    await AsyncStorage.setItem(this.KEY, encrypted);
  }

  static async remove(): Promise<void> {
    await AsyncStorage.removeItem(this.KEY);
  }
}

/** Revoke the local queue key and remove queue and sync metadata on logout. */
export async function purgeEncryptedQueueData(): Promise<void> {
  const store = new EncryptedFileStore();
  await store.revokeKey();
  await EncryptedSyncStore.remove();
  await clearScannerIdentity();
}
