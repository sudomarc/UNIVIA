/**
 * #587 — branchement Orange Money SANDBOX à la comptabilité.
 *
 * Orchestration pure (dépendances injectées, testable sans base) :
 * initiation par la comptabilité, confirmation par webhook signé
 * HMAC-SHA256 horodaté, anti-rejeu par event_id consommé une seule
 * fois, idempotence par transaction_id et référence fournisseur,
 * rapprochement étudiant/échéancier du tenant, exceptions isolées
 * (partiel, supérieur, doublon, référence inconnue, hors tenant —
 * aucun crédit automatique), reçu déterministe, solde et écriture
 * comptable traçable via `recordValidatedPayment`.
 *
 * Fail closed : tout mode autre que `sandbox` est refusé
 * (`paiement_reel_non_autorise`). Le paiement réel exige compte
 * marchand, frais et autorisation explicite de Patrick (#587) ; il
 * n'existe aucun chemin de code ni de base vers le live.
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
import {
  isSandboxAuthorized,
  type FeeDue,
  type OrangeMoneyMode,
  type ReconciliationException,
} from "./orange-money-sandbox.ts";

export type SandboxTxStatus =
  | "pending"
  | "confirmed"
  | "reconciled"
  | "exception";

export type SandboxTxRow = {
  id: string;
  school_id: string;
  student_id: string;
  fee_id: string;
  transaction_id: string;
  provider_reference: string;
  amount_gnf: number;
  status: SandboxTxStatus;
  exception_code: ReconciliationException | null;
  initiated_by: string;
  payment_id: string | null;
  receipt_reference: string | null;
  receipt_sha256: string | null;
  balance_after_gnf: number | null;
  confirmed_at: string | null;
  reconciled_at: string | null;
};

export type SandboxReceiptInfo = {
  reference: string;
  sha256: string;
  lines: string[];
  pdf_bytes: number;
  amount_gnf: number;
  validated_at: string;
};

export type ReconcileDeps = {
  lookupFeeDue: (input: {
    school_id: string;
    student_id: string;
    fee_id: string;
  }) => Promise<FeeDue | null>;
  hasInFlightTransaction: (input: {
    school_id: string;
    student_id: string;
    fee_id: string;
  }) => Promise<boolean>;
  insertTransaction: (tx: Omit<SandboxTxRow, "id">) => Promise<SandboxTxRow>;
  getTransaction: (
    schoolId: string,
    transactionId: string
  ) => Promise<SandboxTxRow | null>;
  updateTransaction: (
    id: string,
    patch: Partial<SandboxTxRow>
  ) => Promise<void>;
  /** Consomme l'event_id une seule fois ; false = rejeu. */
  claimWebhookEvent: (input: {
    event_id: string;
    school_id: string;
    transaction_id: string;
  }) => Promise<boolean>;
  /**
   * Écriture comptable idempotente (paiement validé + reçu au registre),
   * clé d'idempotence = référence fournisseur par école.
   */
  recordValidatedPayment: (input: {
    tx: SandboxTxRow;
    fee: FeeDue;
    receipt: SandboxReceiptInfo;
  }) => Promise<{ payment_id: string; receipt_reference: string }>;
  /** Événement payment.validated vers la comptabilité (outbox #221/#586). */
  notifyPaymentValidated: (input: {
    tx: SandboxTxRow;
    fee: FeeDue;
    event: ValidatedNotificationEvent;
  }) => Promise<void>;
};

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_AMOUNT_GNF = 100_000_000;

export type InitiateResult =
  | { ok: true; transaction: SandboxTxRow }
  | { ok: false; error: string };

export async function initiateSandboxTransaction(
  deps: ReconcileDeps,
  input: {
    mode: OrangeMoneyMode;
    schoolId: string;
    schoolSlug: string;
    studentId: string;
    feeId: string;
    amountGnf: number;
    initiatedBy: string;
    newTransactionId: () => string;
  }
): Promise<InitiateResult> {
  if (!isSandboxAuthorized(input.mode)) {
    return { ok: false, error: "paiement_reel_non_autorise" };
  }
  if (
    !UUID.test(input.schoolId) ||
    !UUID.test(input.studentId) ||
    !UUID.test(input.feeId) ||
    !UUID.test(input.initiatedBy)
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
  const fee = await deps.lookupFeeDue({
    school_id: input.schoolId,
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
  if (
    await deps.hasInFlightTransaction({
      school_id: input.schoolId,
      student_id: input.studentId,
      fee_id: input.feeId,
    })
  ) {
    return { ok: false, error: "doublon_rejete" };
  }
  const transactionId = input.newTransactionId();
  if (!/^om-sbx-[A-Za-z0-9_-]{4,80}$/.test(transactionId)) {
    return { ok: false, error: "transaction_id_invalide" };
  }
  const transaction = await deps.insertTransaction({
    school_id: input.schoolId,
    student_id: input.studentId,
    fee_id: input.feeId,
    transaction_id: transactionId,
    provider_reference: `OMSBX-${transactionId.slice(7)}`,
    amount_gnf: input.amountGnf,
    status: "pending",
    exception_code: null,
    initiated_by: input.initiatedBy,
    payment_id: null,
    receipt_reference: null,
    receipt_sha256: null,
    balance_after_gnf: null,
    confirmed_at: null,
    reconciled_at: null,
  });
  return { ok: true, transaction };
}

export type WebhookResult =
  | {
      ok: true;
      status: "matched";
      transaction: SandboxTxRow;
      receipt: SandboxReceiptInfo;
      balance_gnf: number;
    }
  | {
      ok: true;
      status: "exception";
      code: ReconciliationException;
      transaction: SandboxTxRow | null;
      remaining_gnf: number | null;
    }
  | { ok: false; error: string };

export async function confirmSandboxWebhook(
  deps: ReconcileDeps,
  input: {
    mode: OrangeMoneyMode;
    secret: string;
    signatureHeader: string;
    body: string;
    nowSeconds: number;
    nowIso?: string;
  }
): Promise<WebhookResult> {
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
  let envelope: WebhookEnvelope;
  try {
    envelope = JSON.parse(input.body) as WebhookEnvelope;
  } catch {
    return { ok: false, error: "corps_webhook_invalide" };
  }
  if (
    typeof envelope.id !== "string" ||
    !/^[A-Za-z0-9._:-]{8,120}$/.test(envelope.id) ||
    typeof envelope.school_id !== "string" ||
    !UUID.test(envelope.school_id) ||
    typeof envelope.data?.transaction_id !== "string" ||
    !/^om-sbx-[A-Za-z0-9_-]{4,80}$/.test(envelope.data.transaction_id)
  ) {
    return { ok: false, error: "enveloppe_invalide" };
  }
  const nowIso = input.nowIso ?? new Date().toISOString();
  const tx = await deps.getTransaction(
    envelope.school_id,
    envelope.data.transaction_id
  );
  if (!tx) {
    // Référence inconnue (ou autre tenant) : event_id NON consommé, un
    // webhook arrivé avant l'enregistrement local pourra être rejoué.
    // Aucune information sur les autres établissements n'est divulguée.
    return {
      ok: true,
      status: "exception",
      code: "reference_inconnue",
      transaction: null,
      remaining_gnf: null,
    };
  }

  const claim = () =>
    deps.claimWebhookEvent({
      event_id: envelope.id,
      school_id: envelope.school_id,
      transaction_id: tx.transaction_id,
    });
  const isolate = async (
    code: ReconciliationException,
    remaining: number | null
  ): Promise<WebhookResult> => {
    await deps.updateTransaction(tx.id, {
      status: "exception",
      exception_code: code,
    });
    return {
      ok: true,
      status: "exception",
      code,
      transaction: { ...tx, status: "exception", exception_code: code },
      remaining_gnf: remaining,
    };
  };

  // Anti-rejeu : l'event_id est consommé avant tout rapprochement.
  if (!(await claim())) {
    return {
      ok: true,
      status: "exception",
      code: "doublon_rejete",
      transaction: tx,
      remaining_gnf: tx.balance_after_gnf,
    };
  }
  if (tx.status === "reconciled") {
    return {
      ok: true,
      status: "exception",
      code: "doublon_rejete",
      transaction: tx,
      remaining_gnf: tx.balance_after_gnf ?? 0,
    };
  }
  const amount = Number(envelope.data.amount_gnf);
  if (!Number.isInteger(amount) || amount !== tx.amount_gnf) {
    return isolate("montant_inattendu", null);
  }

  const fee = await deps.lookupFeeDue({
    school_id: tx.school_id,
    student_id: tx.student_id,
    fee_id: tx.fee_id,
  });
  if (!fee) return isolate("reference_inconnue", null);
  if (
    fee.school_id !== tx.school_id ||
    fee.student_id !== tx.student_id ||
    fee.fee_id !== tx.fee_id
  ) {
    return isolate("destinataire_hors_tenant", null);
  }
  const remaining = Math.max(0, fee.due_amount_gnf - fee.paid_amount_gnf);
  if (tx.amount_gnf < remaining) return isolate("montant_partiel", remaining);
  if (tx.amount_gnf > remaining || remaining === 0) {
    return isolate("montant_superieur", remaining > 0 ? remaining : null);
  }

  const receiptReference = `REC-SBX-${tx.transaction_id.slice(7).toUpperCase()}`;
  const receiptInput = {
    reference: receiptReference,
    schoolName: fee.school_name,
    amountGnf: tx.amount_gnf,
    receivedOn: nowIso.slice(0, 10),
    validatedAt: nowIso,
    version: 1,
    paymentMethod: "orange_money_sandbox",
    providerReference: tx.provider_reference,
  };
  const pdf = buildReceiptPdf(receiptInput);
  const receipt: SandboxReceiptInfo = {
    reference: receiptReference,
    sha256: createHash("sha256").update(pdf).digest("hex"),
    lines: receiptLines(receiptInput),
    pdf_bytes: pdf.byteLength,
    amount_gnf: tx.amount_gnf,
    validated_at: nowIso,
  };
  const notification = validateNotificationEvent(
    {
      event_code: "payment.validated",
      dedupe_key: `om:${tx.transaction_id}:validated`,
      payload: { reference: receiptReference, status: "validated" },
      action_path: `/${fee.school_slug}/accounting`,
    },
    fee.school_slug
  );
  if (!notification.ok) return { ok: false, error: notification.error };

  const recorded = await deps.recordValidatedPayment({ tx, fee, receipt });
  const reconciled: SandboxTxRow = {
    ...tx,
    status: "reconciled",
    exception_code: null,
    payment_id: recorded.payment_id,
    receipt_reference: recorded.receipt_reference,
    receipt_sha256: receipt.sha256,
    balance_after_gnf: 0,
    confirmed_at: nowIso,
    reconciled_at: nowIso,
  };
  await deps.updateTransaction(tx.id, {
    status: "reconciled",
    exception_code: null,
    payment_id: recorded.payment_id,
    receipt_reference: recorded.receipt_reference,
    receipt_sha256: receipt.sha256,
    balance_after_gnf: 0,
    confirmed_at: nowIso,
    reconciled_at: nowIso,
  });
  await deps.notifyPaymentValidated({
    tx: reconciled,
    fee,
    event: notification.value,
  });
  return { ok: true, status: "matched", transaction: reconciled, receipt, balance_gnf: 0 };
}
