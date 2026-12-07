/**
 * Adaptateur de stockage Supabase Auth sur expo-secure-store.
 *
 * Implémente l'interface `AuthStorage` attendue par @supabase/supabase-js :
 * getItem, setItem, removeItem. Les valeurs sont stockées dans le keystore/keychain
 * natif (expo-secure-store), jamais en clair dans AsyncStorage.
 *
 * expo-secure-store ne stocke que des chaînes ; supabase-js sérialise/désérialise
 * le JSON côté appelant, donc nous transmettons les chaînes telles quelles.
 */

import * as SecureStore from "expo-secure-store";

const PREFIX = "vc.supabase.auth.";

export const secureStoreStorage = {
  async getItem(key: string): Promise<string | null> {
    return SecureStore.getItemAsync(PREFIX + key);
  },
  async setItem(key: string, value: string): Promise<void> {
    await SecureStore.setItemAsync(PREFIX + key, value);
  },
  async removeItem(key: string): Promise<void> {
    await SecureStore.deleteItemAsync(PREFIX + key).catch(() => undefined);
  },
};
