import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mapReplayScanResponse,
  mapScanResponse,
  doitMettreEnFile,
} from "../src/lib/scanStatus.ts";

test("mapScanResponse : 201 → confirmée avec élève et cours", () => {
  const etat = mapScanResponse(201, {
    ok: true,
    eleve: "Alpha Barry",
    classe: "Licence 2",
    cours: "Mathématiques",
    cours_id: "course-1",
  });
  assert.equal(etat.kind, "confirmee");
  assert.ok(etat.kind === "confirmee" && etat.eleve === "Alpha Barry");
  assert.ok(etat.kind === "confirmee" && etat.classe === "Licence 2");
  assert.ok(etat.kind === "confirmee" && etat.coursId === "course-1");
});

test("mapScanResponse : 200 preview → carte reconnue sans confirmer la présence", () => {
  const etat = mapScanResponse(200, {
    ok: true,
    preview: true,
    eleve: "Alpha Barry",
    classe: "Licence 2",
    cours: "Mathématiques",
    cours_id: "course-1",
  });
  assert.equal(etat.kind, "previsualisation");
  assert.ok(etat.kind === "previsualisation" && etat.eleve === "Alpha Barry");
  assert.ok(etat.kind === "previsualisation" && etat.classe === "Licence 2");
  assert.ok(etat.kind === "previsualisation" && etat.coursId === "course-1");
});

test("mapScanResponse : doublon, QR invalide, pas de cours", () => {
  assert.equal(mapScanResponse(409, { error: "doublon" }).kind, "doublon");
  assert.equal(mapScanResponse(404, { error: "qr_invalide" }).kind, "qr_invalide");
  const pdc = mapScanResponse(404, {
    error: "pas_de_cours",
    heure: "10:30",
    eleve: "Alpha Barry",
    classe: "Licence 2",
  });
  assert.ok(pdc.kind === "pas_de_cours" && pdc.heure === "10:30");
  assert.ok(pdc.kind === "pas_de_cours" && pdc.eleve === "Alpha Barry" && pdc.classe === "Licence 2");
});

test("mapScanResponse : ambiguïté conservée avec les candidats (jamais de choix arbitraire)", () => {
  const etat = mapScanResponse(409, {
    error: "cours_ambigu",
    eleve: "Alpha Barry",
    classe: "Licence 2",
    candidates: [{ id: "a", nom: "Maths", salle: "B12", heure_debut: "08:00", heure_fin: "09:00" }, { id: "b", nom: "Physique", salle: null }],
  });
  assert.ok(etat.kind === "cours_ambigu" && etat.candidates.length === 2);
  assert.ok(etat.kind === "cours_ambigu" && etat.eleve === "Alpha Barry" && etat.classe === "Licence 2");
});

test("mapScanResponse : session expirée et erreur serveur", () => {
  assert.equal(mapScanResponse(401, { error: "session_requise" }).kind, "session_expiree");
  assert.equal(mapScanResponse(500, { error: "erreur_base" }).kind, "erreur_serveur");
  assert.equal(mapScanResponse(403, { error: "role_requis" }).kind, "acces_refuse");
  assert.equal(mapScanResponse(400, { error: "payload_invalide" }).kind, "erreur_requete");
  assert.equal(mapScanResponse(404, { error: "ressource_absente" }).kind, "erreur_requete");
});

test("mapReplayScanResponse : refus serveur isole le scan, session expirée reste réessayable", () => {
  assert.equal(mapReplayScanResponse(201, { ok: true }), "confirme");
  assert.equal(mapReplayScanResponse(409, { error: "doublon" }), "doublon");
  assert.equal(mapReplayScanResponse(404, { error: "qr_invalide" }), "rejete_definitif");
  assert.equal(mapReplayScanResponse(403, { error: "role_requis" }), "contexte_invalide");
  assert.equal(mapReplayScanResponse(401, { error: "session_invalide" }), "reessayer");
  assert.equal(mapReplayScanResponse(503, { error: "erreur_base" }), "reessayer");
});

test("mapReplayScanResponse : le statut HTTP prévaut sur un corps métier incohérent", () => {
  assert.equal(mapReplayScanResponse(403, { error: "doublon" }), "contexte_invalide");
  assert.equal(mapReplayScanResponse(500, { error: "doublon" }), "reessayer");
  assert.equal(mapReplayScanResponse(500, { error: "qr_invalide" }), "reessayer");
  assert.equal(mapReplayScanResponse(400, { error: "qr_invalide" }), "reessayer");
});

test("doitMettreEnFile : uniquement réessayable, jamais rejet définitif ni confirmé (politique en DIRECT)", () => {
  assert.ok(doitMettreEnFile({ kind: "erreur_serveur" }));
  assert.ok(!doitMettreEnFile({ kind: "previsualisation" }));
  assert.ok(!doitMettreEnFile({ kind: "confirmee" }));
  assert.ok(!doitMettreEnFile({ kind: "doublon" }));
  assert.ok(!doitMettreEnFile({ kind: "session_expiree" }));
  assert.ok(!doitMettreEnFile({ kind: "acces_refuse" }));
  assert.ok(!doitMettreEnFile({ kind: "erreur_requete" }));
  assert.ok(!doitMettreEnFile({ kind: "stockage_impossible" }));
  assert.ok(!doitMettreEnFile({ kind: "qr_invalide" }));
  assert.ok(!doitMettreEnFile({ kind: "pas_de_cours", heure: "10:30" }));
  assert.ok(!doitMettreEnFile({ kind: "cours_ambigu", candidates: [] }));
  assert.ok(!doitMettreEnFile({ kind: "salle_invalide" }));
});
