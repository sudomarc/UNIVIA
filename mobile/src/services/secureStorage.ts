/**
 * Adaptateur de stockage sécurisé pour Supabase Auth sur mobile.
 * Utilise expo-secure-store pour chiffrer les tokens au repos.
 */

import * as SecureStore from "expo-secure-store";

/**
 * Interface compatible avec l'adaptateur de stockage attendu par supabase-js.
 * Supabase attend des méthodes getItem, setItem, removeItem.
 */
export const SecureStorageAdapter = {
  async getItem(key: string): Promise<string | null> {
    try {
      const value = await SecureStore.getItemAsync(key);
      return value ?? null;
    } catch {
      return null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    try {
      await SecureStore.setItemAsync(key, value);
    } catch (error) {
      console.error("[SecureStorage] Failed to set item:", error);
      throw error;
    }
  },

  async removeItem(key: string): Promise<void> {
    try {
      await SecureStore.deleteItemAsync(key);
    } catch (error) {
      console.error("[SecureStorage] Failed to remove item:", error);
      throw error;
    }
  },
};

/**
 * Clés de stockage utilisées par Supabase Auth
 */
export const SUPABASE_AUTH_KEYS = {
  accessToken: "sb-access-token",
  refreshToken: "sb-refresh-token",
  session: "sb-session",
} as const;

/**
 * Vérifie si le stockage sécurisé est disponible sur la plateforme actuelle.
 */
export async function isSecureStorageAvailable(): Promise<boolean> {
  try {
    const testKey = "__secure_storage_test__";
    await SecureStore.setItemAsync(testKey, "test");
    const result = await SecureStore.getItemAsync(testKey);
    await SecureStore.deleteItemAsync(testKey);
    return result === "test";
  } catch {
    return false;
  }
}