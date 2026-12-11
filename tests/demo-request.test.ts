import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildDemoMailto,
  buildDemoRequestText,
} from "../src/components/landing/demoContact.ts";

const fields = {
  establishment: "Université Exemple",
  name: "Awa Diallo, directrice",
  contact: "awa@exemple.gn",
  message: "Effectif : 1 200 étudiants.",
};

test("le message de demande de démo reprend les coordonnées saisies", () => {
  const text = buildDemoRequestText(fields);
  assert.match(text, /Établissement : Université Exemple/);
  assert.match(text, /Nom : Awa Diallo, directrice/);
  assert.match(text, /Contact : awa@exemple\.gn/);
  assert.match(text, /Effectif : 1 200 étudiants\./);
});

test("sans adresse de contact configurée, aucun mailto n'est fabriqué", () => {
  assert.equal(buildDemoMailto(fields, null), null);
  assert.equal(buildDemoMailto(fields, ""), null);
  assert.equal(buildDemoMailto(fields, "pas-une-adresse"), null);
});

test("avec une adresse configurée, le mailto est pré-rempli et encodé", () => {
  const mailto = buildDemoMailto(fields, "demo@univia.example");
  assert.ok(mailto);
  assert.ok(mailto.startsWith("mailto:demo@univia.example?subject="));
  const url = new URL(mailto);
  assert.equal(
    url.searchParams.get("subject"),
    "Demande de démo UNIVIA — Université Exemple"
  );
  assert.match(url.searchParams.get("body") ?? "", /Université Exemple/);
});

test("la landing expose le bouton Demander une démo (hero, header, bas de page)", () => {
  for (const path of [
    "src/components/landing/Hero.tsx",
    "src/components/landing/Header.tsx",
    "src/components/landing/Footer.tsx",
  ]) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /Demander une démo/, path);
    assert.match(source, /DEMO_REQUEST_HREF/, path);
  }
  const cta = readFileSync("src/components/landing/CTA.tsx", "utf8");
  assert.match(cta, /DemoRequestForm/);
});
