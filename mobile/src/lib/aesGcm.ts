import forge from "node-forge";

const ALGORITHM = "AES-GCM";
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BITS = 128;
const TAG_BYTES = TAG_BITS / 8;

/** Génère une clé AES-256 aléatoire encodée en base64. */
export function genererCleChiffrement(): string {
  return forge.util.encode64(forge.random.getBytesSync(KEY_BYTES));
}

function bytesCle(cle: string): string {
  const key = forge.util.decode64(cle);
  if (key.length !== KEY_BYTES) {
    throw new Error("Clé AES-256 invalide");
  }
  return key;
}

/** Vérifie le format d'une clé AES-256 récupérée du stockage sécurisé. */
export function validerCleChiffrement(cle: string): void {
  bytesCle(cle);
}

/** Chiffre avec une clé AES-256-GCM et retourne nonce||ciphertext||tag. */
export function chiffrerAvecCle(cle: string, valeur: string): string {
  const nonce = forge.random.getBytesSync(NONCE_BYTES);
  const cipher = forge.cipher.createCipher(ALGORITHM, bytesCle(cle));
  cipher.start({ iv: nonce, tagLength: TAG_BITS });
  cipher.update(forge.util.createBuffer(valeur, "utf8"));
  if (!cipher.finish()) {
    throw new Error("Échec du chiffrement AES-GCM");
  }

  const packed = forge.util.createBuffer();
  packed.putBytes(nonce);
  packed.putBytes(cipher.output.getBytes());
  packed.putBytes(cipher.mode.tag?.getBytes() ?? "");
  return forge.util.encode64(packed.getBytes());
}

/** Déchiffre nonce||ciphertext||tag et vérifie impérativement le tag GCM. */
export function dechiffrerAvecCle(cle: string, valeurChiffree: string): string {
  const packed = forge.util.createBuffer(forge.util.decode64(valeurChiffree));
  if (packed.length() < NONCE_BYTES + TAG_BYTES) {
    throw new Error("Données chiffrées invalides");
  }

  const nonce = packed.getBytes(NONCE_BYTES);
  const ciphertext = packed.getBytes(packed.length() - TAG_BYTES);
  const tag = forge.util.createBuffer(packed.getBytes(TAG_BYTES));
  const decipher = forge.cipher.createDecipher(ALGORITHM, bytesCle(cle));
  decipher.start({ iv: nonce, tag, tagLength: TAG_BITS });
  decipher.update(forge.util.createBuffer(ciphertext, "raw"));
  if (!decipher.finish()) {
    throw new Error("Authentification AES-GCM invalide");
  }
  return forge.util.decodeUtf8(decipher.output.getBytes());
}
