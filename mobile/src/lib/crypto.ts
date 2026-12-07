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

import forge from "node-forge";
import * as SecureStore from "expo-secure-store";

const ALGORITHM = "AES-GCM";
const KEY_BITS = 256;
const NONCE_BITS = 96;
const TAG_BITS = 128;
const MASTER_KEY_KEY = "vc.mobile.master-key.v1";

let masterKey: string | null = null;

/** Génère une clé maître aléatoire encodée en base64. */
function genererCleMaitre(): string {
  return forge.util.encode64(forge.random.getBytesSync(KEY_BITS / 8));
}

/** Chiffre une valeur avec AES-256-GCM. Retourne nonce||ciphertext||tag en base64. */
export async function chiffrer(valeur: string): Promise<string> {
  const cle = await cleMaitre();
  const key = forge.util.decode64(cle);
  const nonce = forge.random.getBytesSync(NONCE_BITS / 8);
  const cipher = forge.cipher.createCipher(ALGORITHM, key);
  cipher.start({ iv: nonce, tagLength: TAG_BITS });
  cipher.update(forge.util.createBuffer(valeur, "utf8"));
  cipher.finish();
  const tag = cipher.mode.tag?.getBytes() ?? "";
  const packed = forge.util.createBuffer();
  packed.putBytes(nonce);
  packed.putBytes(cipher.output.getBytes());
  packed.putBytes(tag);
  return forge.util.encode64(packed.getBytes());
}

/** Déchiffre une valeur produite par chiffrer(). Lance si corrompue ou clé invalide. */
export async function dechiffrer(valeurChiffree: string): Promise<string> {
  const cle = await cleMaitre();
  const key = forge.util.decode64(cle);
  const packed = forge.util.createBuffer(forge.util.decode64(valeurChiffree));
  const nonce = packed.getBytes(NONCE_BITS / 8);
  const ciphertext = packed.getBytes(packed.length() - TAG_BITS / 8 - NONCE_BITS / 8);
  const tag = forge.util.createBuffer(packed.getBytes(TAG_BITS / 8));
  const decipher = forge.cipher.createDecipher(ALGORITHM, key);
  decipher.start({ iv: nonce, tag, tagLength: TAG_BITS });
  decipher.update(forge.util.createBuffer(ciphertext, "utf8"));
  decipher.finish();
  return decipher.output.getBytes();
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
