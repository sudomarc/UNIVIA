import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canIssueSaasInvoice,
  onlineSaasPaymentEnabled,
  reconcileSaasInvoice,
  saasInvoiceTotal,
} from "../src/lib/saas-billing.ts";

/**
 * #212 — facturation SaaS séparée des frais étudiants : totaux exacts,
 * émission après validation fiscale, rapprochement manuel tracé.
 */

test("invoice totals are exact, tax configurable, incoherence refused", () => {
  assert.deepEqual(
    saasInvoiceTotal(
      [{ description: "Abonnement mensuel", quantity: 1, unit_price_gnf: 100000 }],
      null
    ),
    { subtotal_gnf: 100000, tax_gnf: 0, total_gnf: 100000 }
  );
  assert.deepEqual(
    saasInvoiceTotal(
      [{ description: "Abonnement", quantity: 2, unit_price_gnf: 50000 }],
      1800
    ),
    { subtotal_gnf: 100000, tax_gnf: 18000, total_gnf: 118000 }
  );
  assert.equal(saasInvoiceTotal([], null), null);
  assert.equal(
    saasInvoiceTotal(
      [{ description: "", quantity: 1, unit_price_gnf: 10 }],
      null
    ),
    null
  );
  assert.equal(
    saasInvoiceTotal(
      [{ description: "X", quantity: 1, unit_price_gnf: -5 }],
      null
    ),
    null
  );
});

test("official issue requires fiscal validation and platform actor", () => {
  assert.equal(
    canIssueSaasInvoice({
      status: "draft",
      fiscalValidated: false,
      actorRole: "platform",
    }),
    false
  );
  assert.equal(
    canIssueSaasInvoice({
      status: "draft",
      fiscalValidated: true,
      actorRole: "director",
    }),
    false
  );
  assert.equal(
    canIssueSaasInvoice({
      status: "draft",
      fiscalValidated: true,
      actorRole: "platform",
    }),
    true
  );
});

test("reconciliation tracks partial, settled, overpaid and duplicates", () => {
  assert.deepEqual(reconcileSaasInvoice(1000, []), {
    state: "unpaid",
    remaining_gnf: 1000,
  });
  assert.deepEqual(
    reconcileSaasInvoice(1000, [{ amount_gnf: 400, reference: "R1" }]),
    { state: "partial", remaining_gnf: 600 }
  );
  assert.deepEqual(
    reconcileSaasInvoice(1000, [
      { amount_gnf: 400, reference: "R1" },
      { amount_gnf: 600, reference: "R2" },
    ]),
    { state: "settled", remaining_gnf: 0 }
  );
  assert.equal(
    reconcileSaasInvoice(1000, [{ amount_gnf: 1200, reference: "R1" }])?.state,
    "overpaid"
  );
  assert.equal(
    reconcileSaasInvoice(1000, [
      { amount_gnf: 500, reference: "R1" },
      { amount_gnf: 500, reference: "R1" },
    ]),
    null
  );
});

test("online payment stays disabled and tenant cannot self-invoice or self-pay", () => {
  assert.equal(onlineSaasPaymentEnabled({}), false);
  const list = readFileSync(
    "src/app/api/schools/[slug]/subscription/invoices/route.ts",
    "utf8"
  );
  assert.match(list, /emission_facture_plateforme_requise/);
  assert.doesNotMatch(list, /from\("saas_invoices"\)\.insert/);
  const detail = readFileSync(
    "src/app/api/schools/[slug]/subscription/invoices/[invoiceId]/route.ts",
    "utf8"
  );
  assert.match(detail, /reglement_facture_plateforme_requis/);
  assert.match(detail, /annulation_facture_plateforme_requise/);
  const sql = readFileSync(
    "supabase/migrations/20261227000020_saas_billing.sql",
    "utf8"
  );
  assert.match(sql, /credit_note/);
  assert.match(sql, /fiscal_validated boolean not null default false/);
  assert.match(sql, /reference text not null unique/);
});
