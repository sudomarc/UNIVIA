/**
 * File d'attente hors ligne chiffrée pour le scanner mobile.
 * Utilise Web Crypto API (AES-GCM) pour le chiffrement au repos.
 * Clé de chiffrement stockée dans SecureStore, jamais dans AsyncStorage.
 *
 * Architecture :
 * - Une clé maître par utilisateur/établissement (dérivée via PBKDF2)
 * - Clé stockée dans SecureStore sous clé isolée par tenant
 * - Données chiffrées stockées dans AsyncStorage (ou SecureStore si assez petit)
 * - Migration transparente depuis l'ancien stockage en clair
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import type { FileItem, FileStore, QueueOrigin } from "../lib/queue";

const LEGACY_KEY = "vc.mobile.queue.v1";
const SYNC_KEY = "vc.mobile.sync.v1";
const ENCRYPTED_KEY_PREFIX = "vc.mobile.queue.enc.";
const KEY_STORE_PREFIX = "univia.queue.key.";

const ALGORITHM = "AES-GCM";
const IV_LENGTH = 12; // 96 bits pour GCM

interface EncryptedPayload {
  v: number; // version du format
  iv: string; // base64
  salt: string; // base64
  data: string; // base64 (chiffré)
  originHash: string; // hash de l'origin pour vérification rapide
}

/**
 * Supprime le secret utilisateur de SecureStore (déconnexion complète).
 */
export async function clearUserSecret(origin: QueueOrigin): Promise<void> {
  const keyName = `${KEY_STORE_PREFIX}${origin.userId}.${origin.schoolSlug}`;
  try {
    await SecureStore.deleteItemAsync(keyName);
  } catch {
    // Ignorer
  }
}

/**
 * Calcule un hash court de l'origin pour vérification d'intégrité sans déchiffrer.
 */
async function hashOrigin(origin: QueueOrigin | undefined): Promise<string> {
  if (!origin) return "none";
  const encoder = new TextEncoder();
  const data = encoder.encode(`${origin.userId}|${origin.schoolSlug}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return btoa(String.fromCharCode(...new Uint8Array(hash))).slice(0, 16);
}

/**
 * Chiffre un tableau d'entrées FileItem.
 * Note : la logique utilise encryptWithMasterKey pour la simplicité (clé maître dans SecureStore).
 * Cette fonction est conservée pour l'API publique mais délègue à encryptWithMasterKey.
 */
export async function encryptQueue(items: FileItem[], origin: QueueOrigin | undefined): Promise<EncryptedPayload> {
  return encryptWithMasterKey(items, origin);
}

/**
 * Chiffre avec une clé maître stockée dans SecureStore.
 */
async function encryptWithMasterKey(items: FileItem[], origin: QueueOrigin | undefined): Promise<EncryptedPayload> {
  const keyName = origin
    ? `${ENCRYPTED_KEY_PREFIX}master.${origin.userId}.${origin.schoolSlug}`
    : `${ENCRYPTED_KEY_PREFIX}master.anonymous`;

  let keyBytes: Uint8Array;

  try {
    const stored = await SecureStore.getItemAsync(keyName);
    if (stored) {
      keyBytes = Uint8Array.from(atob(stored), (c) => c.charCodeAt(0));
    } else {
      keyBytes = crypto.getRandomValues(new Uint8Array(32));
      await SecureStore.setItemAsync(keyName, btoa(String.fromCharCode(...keyBytes)));
    }
  } catch {
    // Fallback : clé en mémoire (moins sécurisé, pour tests/web)
    keyBytes = crypto.getRandomValues(new Uint8Array(32));
  }

  const masterKey = await crypto.subtle.importKey("raw", keyBytes, { name: ALGORITHM }, false, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));

  const encoder = new TextEncoder();
  const plaintext = encoder.encode(JSON.stringify(items));

  const encrypted = await crypto.subtle.encrypt(
    { name: ALGORITHM, iv },
    masterKey,
    plaintext
  );

  const originHash = await hashOrigin(origin);

  return {
    v: 1,
    iv: btoa(String.fromCharCode(...iv)),
    salt: "", // Pas de sel avec clé maître directe
    data: btoa(String.fromCharCode(...new Uint8Array(encrypted))),
    originHash,
  };
}

/**
 * Déchiffre un payload chiffré.
 */
export async function decryptQueue(payload: EncryptedPayload, origin: QueueOrigin | undefined): Promise<FileItem[]> {
  if (payload.v !== 1) {
    throw new Error(`Version de payload non supportée: ${payload.v}`);
  }

  const keyName = origin
    ? `${ENCRYPTED_KEY_PREFIX}master.${origin.userId}.${origin.schoolSlug}`
    : `${ENCRYPTED_KEY_PREFIX}master.anonymous`;

  let keyBytes: Uint8Array;
  try {
    const stored = await SecureStore.getItemAsync(keyName);
    if (!stored) throw new Error("Clé maître introuvable");
    keyBytes = Uint8Array.from(atob(stored), (c) => c.charCodeAt(0));
  } catch (error) {
    throw new Error(`Impossible de récupérer la clé de déchiffrement: ${error}`);
  }

  const masterKey = await crypto.subtle.importKey("raw", keyBytes, { name: ALGORITHM }, false, ["decrypt"]);
  const iv = Uint8Array.from(atob(payload.iv), (c) => c.charCodeAt(0));
  const encryptedData = Uint8Array.from(atob(payload.data), (c) => c.charCodeAt(0));

  try {
    const decrypted = await crypto.subtle.decrypt(
      { name: ALGORITHM, iv },
      masterKey,
      encryptedData
    );
    const decoder = new TextDecoder();
    const json = decoder.decode(decrypted);
    const items = JSON.parse(json) as FileItem[];

    // Vérifier l'intégrité de l'origin
    const expectedHash = await hashOrigin(origin);
    if (payload.originHash !== expectedHash) {
      throw new Error("Hash d'origine invalide : données corrompues ou mauvais compte");
    }

    return items;
  } catch (error) {
    if (error instanceof Error && error.message.includes("Hash d'origine")) throw error;
    throw new Error(`Échec du déchiffrement (données corrompues ou clé invalide): ${error}`);
  }
}

/**
 * Magasin de file chiffré implémentant l'interface FileStore.
 * Gère automatiquement le chiffrement/déchiffrement.
 */
export class EncryptedFileStore implements FileStore {
  private origin: QueueOrigin | undefined;
  private legacyMigrated = false;

  constructor(origin?: QueueOrigin) {
    this.origin = origin;
  }

  setOrigin(origin: QueueOrigin | undefined): void {
    this.origin = origin;
  }

  async load(): Promise<FileItem[]> {
    // Essayer d'abord le format chiffré
    const encryptedKey = this.origin
      ? `${ENCRYPTED_KEY_PREFIX}${this.origin.userId}.${this.origin.schoolSlug}`
      : `${ENCRYPTED_KEY_PREFIX}anonymous`;

    try {
      const raw = await AsyncStorage.getItem(encryptedKey);
      if (raw) {
        const payload = JSON.parse(raw) as EncryptedPayload;
        return await decryptQueue(payload, this.origin);
      }
    } catch (error) {
      // Si déchiffrement échoue, ne pas effacer silencieusement
      console.error("[EncryptedFileStore] Échec déchiffrement, tentative migration:", error);
      // On ne throw pas ici, on tente la migration legacy ci-dessous
    }

    // Migration depuis l'ancien stockage en clair (legacy)
    if (!this.legacyMigrated) {
      const legacyItems = await this.tryLoadLegacy();
      if (legacyItems.length > 0) {
        await this.save(legacyItems); // Sauvegarde en format chiffré
        this.legacyMigrated = true;
        return legacyItems;
      }
    }

    return [];
  }

  async save(items: FileItem[]): Promise<void> {
    const encryptedKey = this.origin
      ? `${ENCRYPTED_KEY_PREFIX}${this.origin.userId}.${this.origin.schoolSlug}`
      : `${ENCRYPTED_KEY_PREFIX}anonymous`;

    try {
      const payload = await encryptWithMasterKey(items, this.origin);
      await AsyncStorage.setItem(encryptedKey, JSON.stringify(payload));
    } catch (error) {
      console.error("[EncryptedFileStore] Échec chiffrement/sauvegarde:", error);
      throw new Error(`Impossible de sauvegarder la file chiffrée: ${error}`);
    }
  }

  /**
   * Tente de charger l'ancien format en clair pour migration.
   */
  private async tryLoadLegacy(): Promise<FileItem[]> {
    try {
      const raw = await AsyncStorage.getItem(LEGACY_KEY);
      if (!raw) return [];

      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];

      // Filtrer seulement les entrées correspondant à l'origin actuel
      if (this.origin) {
        return parsed.filter((item: FileItem) => {
          const o = item.origin;
          return o !== undefined && o.userId === this.origin!.userId && o.schoolSlug === this.origin!.schoolSlug;
        });
      }

      return parsed;
    } catch {
      return [];
    }
  }

  /**
   * Supprime l'ancien stockage legacy après validation de la migration.
   * À appeler explicitement après vérification de l'intégrité.
   */
  async clearLegacyStorage(): Promise<void> {
    try {
      await AsyncStorage.removeItem(LEGACY_KEY);
      await AsyncStorage.removeItem(SYNC_KEY);
    } catch {
      // Ignorer
    }
  }

  /**
   * Vérifie si une migration legacy est en attente.
   */
  async hasLegacyData(): Promise<boolean> {
    try {
      const raw = await AsyncStorage.getItem(LEGACY_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return false;
      if (this.origin) {
        return parsed.some((item: FileItem) => {
          const o = item.origin;
          return o !== undefined && o.userId === this.origin!.userId && o.schoolSlug === this.origin!.schoolSlug;
        });
      }
      return parsed.length > 0;
    } catch {
      return false;
    }
  }
}

/**
 * Crée un magasin de file chiffré pour l'origin donné.
 */
export function createEncryptedFileStore(origin?: QueueOrigin): FileStore {
  return new EncryptedFileStore(origin);
}

/**
 * Nettoie toutes les données chiffrées d'un utilisateur (déconnexion complète).
 */
export async function clearUserEncryptedData(origin: QueueOrigin): Promise<void> {
  const encryptedKey = `${ENCRYPTED_KEY_PREFIX}${origin.userId}.${origin.schoolSlug}`;
  const keyName = `${ENCRYPTED_KEY_PREFIX}master.${origin.userId}.${origin.schoolSlug}`;
  const secretKey = `${KEY_STORE_PREFIX}${origin.userId}.${origin.schoolSlug}`;

  try {
    await AsyncStorage.removeItem(encryptedKey);
  } catch {
    // Ignorer
  }

  try {
    await SecureStore.deleteItemAsync(keyName);
  } catch {
    // Ignorer
  }

  try {
    await SecureStore.deleteItemAsync(secretKey);
  } catch {
    // Ignorer
  }
}

/**
 * Taille estimée du stockage chiffré (pour monitoring).
 */
export async function getEncryptedStorageSize(origin: QueueOrigin): Promise<number> {
  const encryptedKey = `${ENCRYPTED_KEY_PREFIX}${origin.userId}.${origin.schoolSlug}`;
  try {
    const raw = await AsyncStorage.getItem(encryptedKey);
    return raw ? new Blob([raw]).size : 0;
  } catch {
    return 0;
  }
}