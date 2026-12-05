/**
 * Adaptateur de stockage sécurisé pour Supabase Auth sur mobile.
 * Utilise Expo SecureStore (iOS Keychain / Android Keystore) au lieu d'AsyncStorage.
 *
 * Contraintes SecureStore (Expo SDK 51) :
 * - Limite de taille par valeur : 2048 octets (iOS) / ~256 Ko (Android ancien) — les tokens JWT tiennent largement.
 * - Opérations asynchrones uniquement.
 * - Nécessite le plugin natif "expo-secure-store" dans app.json.
 * - Non disponible sur web (fallback vers stockage en mémoire pour les tests).
 */

import * as SecureStore from "expo-secure-store";

const PREFIX = "univia.supabase.auth.";

/** Interface compatible avec l'adaptateur de stockage attendu par @supabase/supabase-js */
export interface SecureStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  getAllKeys?(): Promise<string[]>;
}

/** Stockage en mémoire pour l'environnement web / tests (fallback) */
const memoryStorage = new Map<string, string>();

async function isSecureStoreAvailable(): Promise<boolean> {
  try {
    // SecureStore n'est pas disponible sur web
    if (typeof window !== "undefined" && window.navigator?.product === "ReactNative") {
      return true;
    }
    // Expo Go / development build : tester une opération réelle
    await SecureStore.getItemAsync(`${PREFIX}health-check`);
    return true;
  } catch {
    return false;
  }
}

/**
 * Crée l'adaptateur de stockage sécurisé pour Supabase.
 * Utilise SecureStore sur natif, fallback mémoire sur web/tests.
 */
export async function createSecureStorageAdapter(): Promise<SecureStorageAdapter> {
  const available = await isSecureStoreAvailable();

  if (available) {
    return {
      async getItem(key: string): Promise<string | null> {
        try {
          return await SecureStore.getItemAsync(`${PREFIX}${key}`);
        } catch {
          return null;
        }
      },
      async setItem(key: string, value: string): Promise<void> {
        try {
          await SecureStore.setItemAsync(`${PREFIX}${key}`, value);
        } catch (error) {
          // Gestion des erreurs de quota / taille
          if (error instanceof Error && /quota|size|limit/i.test(error.message)) {
            throw new Error(`SecureStore quota dépassé pour la clé "${key}" : ${error.message}`);
          }
          throw error;
        }
      },
      async removeItem(key: string): Promise<void> {
        try {
          await SecureStore.deleteItemAsync(`${PREFIX}${key}`);
        } catch {
          // Ignorer les erreurs de suppression (clé inexistante, etc.)
        }
      },
      async getAllKeys(): Promise<string[]> {
        // SecureStore n'expose pas getAllKeys, on retourne un tableau vide
        // Supabase n'utilise pas cette méthode pour le stockage des tokens
        return [];
      },
    };
  }

  // Fallback mémoire pour web / tests
  return {
    async getItem(key: string): Promise<string | null> {
      return memoryStorage.get(`${PREFIX}${key}`) ?? null;
    },
    async setItem(key: string, value: string): Promise<void> {
      memoryStorage.set(`${PREFIX}${key}`, value);
    },
    async removeItem(key: string): Promise<void> {
      memoryStorage.delete(`${PREFIX}${key}`);
    },
    async getAllKeys(): Promise<string[]> {
      return Array.from(memoryStorage.keys()).map((k) => k.replace(PREFIX, ""));
    },
  };
}

/**
 * Migre les tokens Supabase depuis AsyncStorage vers SecureStore.
 * À appeler une seule fois au premier démarrage après mise à jour.
 * Retourne true si une migration a eu lieu, false si rien à migrer.
 */
export async function migrateSupabaseTokensFromAsyncStorage(): Promise<boolean> {
  // Import dynamique pour ne pas casser le web
  let AsyncStorage: typeof import("@react-native-async-storage/async-storage");
  try {
    AsyncStorage = await import("@react-native-async-storage/async-storage");
  } catch {
    return false; // Web : pas d'AsyncStorage natif
  }

  const adapter = await createSecureStorageAdapter();
  let migrated = false;

  // Clés connues utilisées par supabase-js avec AsyncStorage
  const knownKeys = [
    "sb-auth-token",
    "supabase.auth.token",
    "sb-init-token",
    "sb-refresh-token",
  ];

  for (const key of knownKeys) {
    try {
      const value = await AsyncStorage.default.getItem(key);
      if (value) {
        await adapter.setItem(key, value);
        await AsyncStorage.default.removeItem(key);
        migrated = true;
      }
    } catch {
      // Ignorer les erreurs individuelles
    }
  }

  // Aussi vérifier toutes les clés qui commencent par "supabase."
  try {
    const allKeys = await AsyncStorage.default.getAllKeys();
    for (const key of allKeys) {
      if (key.startsWith("supabase.") || key.startsWith("sb-")) {
        const value = await AsyncStorage.default.getItem(key);
        if (value) {
          await adapter.setItem(key, value);
          await AsyncStorage.default.removeItem(key);
          migrated = true;
        }
      }
    }
  } catch {
    // Ignorer
  }

  return migrated;
}

/**
 * Supprime complètement les anciens tokens d'AsyncStorage (nettoyage post-migration).
 * À appeler après validation de la migration.
 */
export async function clearLegacyAsyncStorageTokens(): Promise<void> {
  let AsyncStorage: typeof import("@react-native-async-storage/async-storage");
  try {
    AsyncStorage = await import("@react-native-async-storage/async-storage");
  } catch {
    return;
  }

  const knownKeys = [
    "sb-auth-token",
    "supabase.auth.token",
    "sb-init-token",
    "sb-refresh-token",
  ];

  for (const key of knownKeys) {
    try {
      await AsyncStorage.default.removeItem(key);
    } catch {
      // Ignorer
    }
  }

  try {
    const allKeys = await AsyncStorage.default.getAllKeys();
    for (const key of allKeys) {
      if (key.startsWith("supabase.") || key.startsWith("sb-")) {
        await AsyncStorage.default.removeItem(key);
      }
    }
  } catch {
    // Ignorer
  }
}