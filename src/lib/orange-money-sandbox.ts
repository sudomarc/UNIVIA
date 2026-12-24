/**
 * #587 — Orange Money sandbox et rapprochement automatique.
 *
 * Décision Patrick requise avant paiement réel (compte marchand, frais,
 * autorisation explicite) : ce module n'a aucune dépendance réseau et
 * refuse tout mode autre que `sandbox` (`paiement_reel_non_autorise`).
 *
 * Parcours prouvé avec des données synthétiques : initiation, confirmation
 * par webhook signé HMAC-SHA256 (#435), rapprochement automatique de
 * l'élève et de l'échéancier, émission du reçu PDF déterministe (#302),
 * solde à jour et événement `payment.validated` conforme à l'outbox (#221).
 * La comptabilité ne traite plus que les exceptions isolées : doublon,
 * montant partiel ou supérieur, référence inconnue, hors tenant.
 * Le rejeu d'un webhook est sans double crédit (idempotence par event_id
 * et transaction_id). Branché à la comptabilité en sandbox uniquement
 * (orange-money-reconcile.ts + orange-money-server.ts + routes, bloc F) :
 * écriture traçable, reçu au registre, solde. Le paiement réel exige
 * compte marchand, frais et autorisation explicite de Patrick (#587).
 */

import { createHash } from "node:crypto";
import {
  verifyWebhookSignature,
  type WebhookEnvelope,
} from "./partner-api.ts";
import {
  validateNotificationEvent,
  type ValidatedNotificationEvent,
} from "./notification-events.ts";
import { buildReceiptPdf, receiptLines } from "./payment-receipt.ts";

export type OrangeMoneyMode = "sandbox" | "live";

export type ReconciliationException =
  | "doublon_rejete"
  | "montant_partiel"
  | "montant_superieur"
  | "reference_inconnue"
  | "destinataire_hors_tenant"
  | "montant_inattendu";

export type FeeDue = {
  school_id: string;
  school_slug: string;
  school_name: string;
  student_id: string;
  fee_id: string;
  reference: string;
  due_amount_gnf: number;
  paid_amount_gnf: number;
  due_date: string;
};

export type SandboxTransaction = {
  transaction_id: string;
  provider_reference: string;
  school_id: string;
  school_slug: string;
  student_id: string;
  fee_id: string;
  amount_gnf: number;
  status: "pending" | "confirmed" | "reconciled" | "exception";
  created_at: string;
  confirmed_at: string | null;
  exception_code: ReconciliationException | null;
  receipt_sha256: string | null;
};

export type SandboxReceipt = {
  reference: string;
  school_id: string;
  school_slug: string;
  school_name: string;
  student_id: string;
  fee_id: string;
  transaction_id: string;
  provider_reference: string;
  amount_gnf: number;
  validated_at: string;
  sha256: string;
  lines: string[];
  pdf_bytes: number;
};

export type OrangeMoneySandboxStore = {
  transactions: SandboxTransaction[];
  receipts: SandboxReceipt[];
  webhook_event_ids: Set<string>;
};

export type SandboxDeps = {
  lookupFee: (input: {
    school_id: string;
    school_slug: string;
    student_id: string;
    fee_id: string;
  }) => Promise<FeeDue | null> | FeeDue | null;
};

export function createOrangeMoneySandboxStore(): OrangeMoneySandboxStore {
  return { transactions: [], receipts: [], webhook_event_ids: new Set() };
}

const ID = /^[A-Za-z0-9_-]{3,80}$/;
const MAX_AMOUNT_GNF = 100_000_000;

/** Fail closed : aucun mode réel n'est atteignable depuis ce module. */
export function isSandboxAuthorized(mode: OrangeMoneyMode): boolean {
  return mode === "sandbox";
}

export type InitiateSandboxInput = {
  mode: OrangeMoneyMode;
  schoolId: string;
  schoolSlug: string;
  studentId: string;
  feeId: string;
  amountGnf: number;
  newTransactionId: () => string;
  nowIso?: string;
};

export type InitiateSandboxResult =
  | { ok: true; transaction: SandboxTransaction }
  | { ok: false; error: string };

export async function initiateOrangeMoneySandbox(
  store: OrangeMoneySandboxStore,
  input: InitiateSandboxInput,
  deps: SandboxDeps
): Promise<InitiateSandboxResult> {
  if (!isSandboxAuthorized(input.mode)) {
    return { ok: false, error: "paiement_reel_non_autorise" };
  }
  if (
    !ID.test(input.schoolId) ||
    !/^[a-z0-9-]{1,80}$/.test(input.schoolSlug) ||
    !ID.test(input.studentId) ||
    !ID.test(input.feeId)
  ) {
    return { ok: false, error: "identifiants_invalides" };
  }
  if (
    !Number.isInteger(input.amountGnf) ||
    input.amountGnf <= 0 ||
    input.amountGnf > MAX_AMOUNT_GNF
  ) {
    return { ok: false, error: "montant_invalide" };
  }
  const fee = await deps.lookupFee({
    school_id: input.schoolId,
    school_slug: input.schoolSlug,
    student_id: input.studentId,
    fee_id: input.feeId,
  });
  if (!fee) return { ok: false, error: "echeance_inconnue" };
  if (
    fee.school_id !== input.schoolId ||
    fee.school_slug !== input.schoolSlug ||
    fee.student_id !== input.studentId ||
    fee.fee_id !== input.feeId
  ) {
    return { ok: false, error: "destinataire_hors_tenant" };
  }
  const duplicate = store.transactions.some(
    (t) =>
      t.school_id === input.schoolId &&
      t.student_id === input.studentId &&
      t.fee_id === input.feeId &&
      (t.status === "pending" || t.status === "confirmed" || t.status === "reconciled")
  );
  if (duplicate) return { ok: false, error: "doublon_rejete" };
  const transactionId = input.newTransactionId();
  if (!/^om-sbx-[A-Za-z0-9_-]{4,80}$/.test(transactionId)) {
    return { ok: false, error: "transaction_id_invalide" };
  }
  if (store.transactions.some((t) => t.transaction_id === transactionId)) {
    return { ok: false, error: "doublon_rejete" };
  }
  const transaction: SandboxTransaction = {
    transaction_id: transactionId,
    provider_reference: `OMSBX-${transactionId.slice(7)}`,
    school_id: input.schoolId,
    school_slug: input.schoolSlug,
    student_id: input.studentId,
    fee_id: input.feeId,
    amount_gnf: input.amountGnf,
    status: "pending",
    created_at: input.nowIso ?? new Date().toISOString(),
    confirmed_at: null,
    exception_code: null,
    receipt_sha256: null,
  };
  store.transactions.push(transaction);
  return { ok: true, transaction };
}

export type ReconciliationResult =
  | {
      ok: true;
      status: "matched";
      transaction: SandboxTransaction;
      receipt: SandboxReceipt;
      balanceGnf: number;
      notificationEvent: ValidatedNotificationEvent;
    }
  | {
      ok: true;
      status: "exception";
      code: ReconciliationException;
      transaction: SandboxTransaction | null;
      remainingGnf: number | null;
    }
  | { ok: false; error: string };

/**
 * Rapprochement automatique d'une transaction confirmée avec l'échéance
 * du tenant. Seul un montant exactement égal au solde dû est validé et
 * donne lieu à reçu ; toute anomalie est isolée pour la comptabilité,
 * sans crédit automatique ni écrasement.
 */
export async function reconcileOrangeMoneySandbox(
  store: OrangeMoneySandboxStore,
  transaction: SandboxTransaction,
  deps: SandboxDeps,
  nowIso: string
): Promise<ReconciliationResult> {
  const existing = store.receipts.find(
    (r) => r.transaction_id === transaction.transaction_id
  );
  if (existing) {
    return {
      ok: true,
      status: "exception",
      code: "doublon_rejete",
      transaction,
      remainingGnf: 0,
    };
  }
  const alreadyCredited = store.transactions.some(
    (t) =>
      t.transaction_id !== transaction.transaction_id &&
      t.provider_reference === transaction.provider_reference &&
      t.status === "reconciled"
  );
  if (alreadyCredited) {
    transaction.status = "exception";
    transaction.exception_code = "doublon_rejete";
    return {
      ok: true,
      status: "exception",
      code: "doublon_rejete",
      transaction,
      remainingGnf: null,
    };
  }
  const fee = await deps.lookupFee({
    school_id: transaction.school_id,
    school_slug: transaction.school_slug,
    student_id: transaction.student_id,
    fee_id: transaction.fee_id,
  });
  if (!fee) {
    transaction.status = "exception";
    transaction.exception_code = "reference_inconnue";
    return {
      ok: true,
      status: "exception",
      code: "reference_inconnue",
      transaction,
      remainingGnf: null,
    };
  }
  if (
    fee.school_id !== transaction.school_id ||
    fee.school_slug !== transaction.school_slug ||
    fee.student_id !== transaction.student_id ||
    fee.fee_id !== transaction.fee_id
  ) {
    transaction.status = "exception";
    transaction.exception_code = "destinataire_hors_tenant";
    return {
      ok: true,
      status: "exception",
      code: "destinataire_hors_tenant",
      transaction,
      remainingGnf: null,
    };
  }
  const remaining = Math.max(0, fee.due_amount_gnf - fee.paid_amount_gnf);
  const isolate = (code: ReconciliationException): ReconciliationResult => {
    transaction.status = "exception";
    transaction.exception_code = code;
    return {
      ok: true,
      status: "exception",
      code,
      transaction,
      remainingGnf: remaining > 0 ? remaining : null,
    };
  };
  if (transaction.amount_gnf < remaining) {
    return isolate("montant_partiel");
  }
  if (transaction.amount_gnf > remaining || remaining === 0) {
    return isolate("montant_superieur");
  }

  const lines = receiptLines({
    reference: fee.reference,
    schoolName: fee.school_name,
    amountGnf: transaction.amount_gnf,
    receivedOn: nowIso.slice(0, 10),
    validatedAt: nowIso,
    version: 1,
    paymentMethod: "orange_money_sandbox",
    providerReference: transaction.provider_reference,
  });
  const pdf = buildReceiptPdf({
    reference: fee.reference,
    schoolName: fee.school_name,
    amountGnf: transaction.amount_gnf,
    receivedOn: nowIso.slice(0, 10),
    validatedAt: nowIso,
    version: 1,
    paymentMethod: "orange_money_sandbox",
    providerReference: transaction.provider_reference,
  });
  const sha256 = createHash("sha256").update(pdf).digest("hex");
  const receipt: SandboxReceipt = {
    reference: fee.reference,
    school_id: fee.school_id,
    school_slug: fee.school_slug,
    school_name: fee.school_name,
    student_id: fee.student_id,
    fee_id: fee.fee_id,
    transaction_id: transaction.transaction_id,
    provider_reference: transaction.provider_reference,
    amount_gnf: transaction.amount_gnf,
    validated_at: nowIso,
    sha256,
    lines,
    pdf_bytes: pdf.byteLength,
  };
  const notificationEvent = validateNotificationEvent(
    {
      event_code: "payment.validated",
      dedupe_key: `om:${transaction.transaction_id}:validated`,
      payload: { reference: fee.reference, status: "validated" },
      action_path: `/${fee.school_slug}/accounting`,
    },
    fee.school_slug
  );
  if (!notificationEvent.ok) {
    return { ok: false, error: notificationEvent.error };
  }
  transaction.status = "reconciled";
  transaction.exception_code = null;
  transaction.receipt_sha256 = sha256;
  store.receipts.push(receipt);
  return {
    ok: true,
    status: "matched",
    transaction,
    receipt,
    balanceGnf: 0,
    notificationEvent: notificationEvent.value,
  };
}

export type ConfirmWebhookInput = {
  mode: OrangeMoneyMode;
  secret: string;
  signatureHeader: string;
  body: string;
  nowSeconds: number;
  nowIso?: string;
};

/**
 * Confirmation par webhook signé HMAC horodaté (#435). Un event_id déjà
 * traité est rejoué sans effet ; un event_id inconnu avec signature valide
 * est enregistré avant tout rapprochement (anti-rejeu).
 */
export async function confirmOrangeMoneySandboxWebhook(
  store: OrangeMoneySandboxStore,
  input: ConfirmWebhookInput,
  deps: SandboxDeps
): Promise<ReconciliationResult | { ok: false; error: string }> {
  if (!isSandboxAuthorized(input.mode)) {
    return { ok: false, error: "paiement_reel_non_autorise" };
  }
  if (typeof input.secret !== "string" || input.secret.length < 16) {
    return { ok: false, error: "signature_invalide_ou_expiree" };
  }
  if (
    !verifyWebhookSignature(
      input.secret,
      input.signatureHeader,
      input.body,
      input.nowSeconds
    )
  ) {
    return { ok: false, error: "signature_invalide_ou_expiree" };
  }
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(input.body) as Record<string, unknown>;
  } catch {
    return { ok: false, error: "corps_webhook_invalide" };
  }
  const envelope = payload as unknown as WebhookEnvelope;
  if (
    typeof envelope.id !== "string" ||
    !/^[A-Za-z0-9._:-]{8,120}$/.test(envelope.id) ||
    typeof envelope.school_id !== "string" ||
    !ID.test(envelope.school_id) ||
    typeof envelope.data?.transaction_id !== "string"
  ) {
    return { ok: false, error: "enveloppe_invalide" };
  }
  if (store.webhook_event_ids.has(envelope.id)) {
    const already = store.transactions.find(
      (t) => t.transaction_id === envelope.data.transaction_id
    );
    if (already) {
      return {
        ok: true,
        status: "exception",
        code: "doublon_rejete",
        transaction: already,
        remainingGnf: null,
      };
    }
    return {
      ok: true,
      status: "exception",
      code: "reference_inconnue",
      transaction: null,
      remainingGnf: null,
    };
  }
  const transaction = store.transactions.find(
    (t) => t.transaction_id === envelope.data.transaction_id
  );
  if (!transaction) {
    // Référence inconnue : event_id NON consommé, un webhook arrivé avant
    // l'enregistrement local de la transaction pourra être rejoué.
    return {
      ok: true,
      status: "exception",
      code: "reference_inconnue",
      transaction: null,
      remainingGnf: null,
    };
  }
  if (transaction.school_id !== envelope.school_id) {
    store.webhook_event_ids.add(envelope.id);
    return {
      ok: true,
      status: "exception",
      code: "destinataire_hors_tenant",
      transaction,
      remainingGnf: null,
    };
  }
  const amount = Number(envelope.data.amount_gnf);
  if (!Number.isInteger(amount) || amount !== transaction.amount_gnf) {
    store.webhook_event_ids.add(envelope.id);
    transaction.status = "exception";
    transaction.exception_code = "montant_inattendu";
    return {
      ok: true,
      status: "exception",
      code: "montant_inattendu",
      transaction,
      remainingGnf: null,
    };
  }
  if (transaction.status === "reconciled") {
    store.webhook_event_ids.add(envelope.id);
    return {
      ok: true,
      status: "exception",
      code: "doublon_rejete",
      transaction,
      remainingGnf: 0,
    };
  }
  store.webhook_event_ids.add(envelope.id);
  transaction.status = "confirmed";
  transaction.confirmed_at = input.nowIso ?? new Date().toISOString();
  return reconcileOrangeMoneySandbox(
    store,
    transaction,
    deps,
    transaction.confirmed_at
  );
}
