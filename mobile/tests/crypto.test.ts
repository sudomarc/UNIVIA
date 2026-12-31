import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chiffrerAvecCle,
  dechiffrerAvecCle,
  genererCleChiffrement,
  validerCleChiffrement,
} from "../src/lib/aesGcm.ts";

test("AES-256-GCM payload round-trips with the persisted nonce/ciphertext/tag format", () => {
  const key = genererCleChiffrement();
  const message = JSON.stringify([{ code_qr: "SYNTHETIC-001", etat: "en_attente" }]);
  const encrypted = chiffrerAvecCle(key, message);

  assert.notEqual(encrypted, message);
  assert.equal(dechiffrerAvecCle(key, encrypted), message);
});

test("AES-GCM opens the standard nonce||ciphertext||tag encoding used by Web Crypto", () => {
  const key = Buffer.alloc(32).toString("base64");
  const nonce = Buffer.alloc(12);
  const ciphertext = Buffer.from("cea7403d4d606b6e074ec5d3baf39d18", "hex");
  const tag = Buffer.from("d0d1c8a799996bf0265b98b5d48ab919", "hex");
  const persistedPayload = Buffer.concat([nonce, ciphertext, tag]).toString("base64");

  assert.equal(dechiffrerAvecCle(key, persistedPayload), "\0".repeat(16));
});

test("AES-GCM rejects tampered data and malformed keys", () => {
  const key = genererCleChiffrement();
  const encrypted = chiffrerAvecCle(key, "synthetic queue");
  const bytes = Buffer.from(encrypted, "base64");
  bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 1;

  assert.throws(() => dechiffrerAvecCle(key, bytes.toString("base64")), /Authentification/);
  assert.throws(() => validerCleChiffrement("invalid"), /Clé AES-256 invalide/);
  assert.throws(() => dechiffrerAvecCle(key, "AA=="), /Données chiffrées invalides/);
});

test("AES-256-GCM round-trips accented French text without mojibake", () => {
  const key = genererCleChiffrement();
  const message = JSON.stringify([{ eleve: "Élève synthétique — Présences à Conakry", etat: "en_attente" }]);
  const encrypted = chiffrerAvecCle(key, message);
  assert.equal(dechiffrerAvecCle(key, encrypted), message);
  // A second save/load cycle must not progressively corrupt the text.
  assert.equal(dechiffrerAvecCle(key, chiffrerAvecCle(key, dechiffrerAvecCle(key, encrypted))), message);
});
