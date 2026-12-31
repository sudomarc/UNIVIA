/**
 * Couche cryptographique applicative pour le stockage mobile UNIVIA.
 *
 * Choix : node-forge (AES-256-GCM) au lieu de `crypto.subtle`.
 * Raison : Hermes (Expo SDK 51) n'expose pas de Web Crypto API fiable dans tous les
 * environnements natifs ; node-forge est une implémentation JS maintenue, sans dépendance
 * native, et déjà présente dans les dépendances du projet (override package.json).
 *
 * Le maître-clé est généré une fois et stocké dans expo-secure-store (keystore/keychain
 * natif). Jamais dans AsyncStorage. Les données chiffrées (nonce + ciphertext + tag) sont
 * stockées dans AsyncStorage.
 */

import * as SecureStore from "expo-secure-store";

import {
  chiffrerAvecCle,
  dechiffrerAvecCle,
  genererCleChiffrement,
} from "./aesGcm";
export {
  chiffrerAvecCle,
  dechiffrerAvecCle,
  genererCleChiffrement,
  validerCleChiffrement,
} from "./aesGcm";

const MASTER_KEY_KEY = "vc.mobile.master-key.v1";

let masterKey: string | null = null;

/** Génère une clé maître aléatoire encodée en base64. */
function genererCleMaitre(): string {
  return genererCleChiffrement();
}

/** Chiffre une valeur avec AES-256-GCM. Retourne nonce||ciphertext||tag en base64. */
export async function chiffrer(valeur: string): Promise<string> {
  const cle = await cleMaitre();
  return chiffrerAvecCle(cle, valeur);
}

/** Déchiffre une valeur produite par chiffrer(). Lance si corrompue ou clé invalide. */
export async function dechiffrer(valeurChiffree: string): Promise<string> {
  const cle = await cleMaitre();
  return dechiffrerAvecCle(cle, valeurChiffree);
}

/** Récupère (ou crée) la clé maître depuis SecureStore. */
async function cleMaitre(): Promise<string> {
  if (masterKey) return masterKey;
  const existante = await SecureStore.getItemAsync(MASTER_KEY_KEY);
  if (existante) {
    masterKey = existante;
    return masterKey;
  }
  const nouvelle = genererCleMaitre();
  await SecureStore.setItemAsync(MASTER_KEY_KEY, nouvelle);
  masterKey = nouvelle;
  return nouvelle;
}

/** Détruit la clé maître (réinitialisation / perte de session). Les données chiffrées
 *  deviennent illisibles — stratégie de récupération documentée dans le rapport #311. */
export async function detruireCleMaitre(): Promise<void> {
  masterKey = null;
  await SecureStore.deleteItemAsync(MASTER_KEY_KEY).catch(() => undefined);
}

export { MASTER_KEY_KEY };
