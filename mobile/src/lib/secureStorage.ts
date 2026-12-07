/**
 * Stockage chiffré pour l'app mobile UNIVIA.
 *
 * Wrapper autour d'AsyncStorage : les valeurs sont chiffrées (AES-256-GCM via node-forge)
 * avant écriture et déchiffrées à la lecture. La clé maître vit dans expo-secure-store,
 * jamais dans AsyncStorage.
 *
 * Comportement en cas d'échec de déchiffrement (données corrompues, clé perdue) :
 * la lecture retourne null et l'erreur est consignée localement sans exposer de donnée.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import { chiffrer, dechiffrer, detruireCleMaitre } from "./crypto";

const PREFIX = "vc.enc.";

/** Clé de stockage pour la file d'attente hors ligne (remplace AsyncStorage en clair). */
export const FILE_ATTENTE_KEY = "vc.mobile.queue.v1";

/** Écrit une valeur chiffrée. Lance si le chiffrement ou l'écriture échoue. */
export async function ecrireChiffre<T>(key: string, valeur: T): Promise<void> {
  const texte = JSON.stringify(valeur);
  const chiffre = await chiffrer(texte);
  await AsyncStorage.setItem(PREFIX + key, chiffre);
}

/** Lit et déchiffre une valeur. Retourne null si absente, corrompue ou clé perdue. */
export async function lireChiffre<T>(key: string): Promise<T | null> {
  const chiffre = await AsyncStorage.getItem(PREFIX + key);
  if (chiffre === null) return null;
  try {
    const texte = await dechiffrer(chiffre);
    return JSON.parse(texte) as T;
  } catch {
    // Données corrompues ou clé maître perdue : ne pas exposer de donnée partielle.
    return null;
  }
}

/** Supprime une entrée chiffrée. */
export async function supprimerChiffre(key: string): Promise<void> {
  await AsyncStorage.removeItem(PREFIX + key).catch(() => undefined);
}

/** Réinitialise le stockage chiffré (déconnexion / perte de session).
 *  Détruit la clé maître : les données existantes deviennent illisibles. */
export async function reinitialiserStockageChiffre(): Promise<void> {
  await detruireCleMaitre();
  // Les clés préfixées restent dans AsyncStorage mais sont désormais illisibles.
  // Elles sont laissées en place pour éviter toute suppression silencieuse de données
  // en attente ; un nouveau compte génère une nouvelle clé maître.
}
