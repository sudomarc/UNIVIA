import "server-only";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { emitNotificationFromServer } from "@/lib/notification-outbox-server";
import {
  confirmSandboxWebhook,
  initiateSandboxTransaction,
  type ReconcileDeps,
  type SandboxTxRow,
  type WebhookResult,
  type InitiateResult,
} from "@/lib/orange-money-reconcile";
import type { OrangeMoneyMode } from "@/lib/orange-money-sandbox";

/**
 * Adaptateur Supabase (service_role, serveur uniquement) du sandbox
 * Orange Money (#587). Fail closed :
 * - `ORANGE_MONEY_MODE=live` est toujours refusé : aucun compte
 *   marchand, aucun frais, aucune autorisation de paiement réel ;
 * - le sandbox exige l'activation explicite
 *   `ORANGE_MONEY_SANDBOX_ENABLED=true` et, pour le webhook, un secret
 *   `ORANGE_MONEY_SANDBOX_WEBHOOK_SECRET` d'au moins 16 caractères ;
 * - sans cette configuration, initiation et webhook répondent
 *   `sandbox_non_configure` et rien n'est écrit.
 */

export type SandboxConfig =
  | { ok: true; mode: "sandbox"; secret: string }
  | { ok: false; error: string };

export function readSandboxConfig(
  env: Record<string, string | undefined> = process.env
): SandboxConfig {
  const mode = (env.ORANGE_MONEY_MODE ?? "sandbox") as OrangeMoneyMode;
  if (mode !== "sandbox") {
    return { ok: false, error: "paiement_reel_non_autorise" };
  }
  if (env.ORANGE_MONEY_SANDBOX_ENABLED !== "true") {
    return { ok: false, error: "sandbox_non_configure" };
  }
  const secret = env.ORANGE_MONEY_SANDBOX_WEBHOOK_SECRET ?? "";
  if (secret.length < 16) {
    return { ok: false, error: "sandbox_non_configure" };
  }
  return { ok: true, mode: "sandbox", secret };
}

type Admin = ReturnType<typeof createSupabaseAdmin>;

const TX_COLUMNS =
  "id,school_id,student_id,fee_id,transaction_id,provider_reference,amount_gnf,status,exception_code,initiated_by,payment_id,receipt_reference,receipt_sha256,balance_after_gnf,confirmed_at,reconciled_at";

function buildDeps(admin: Admin): ReconcileDeps {
  return {
    lookupFeeDue: async ({ school_id, student_id, fee_id }) => {
      const [{ data: school }, { data: student }, { data: fee }] =
        await Promise.all([
          admin.from("schools").select("id,slug,name").eq("id", school_id).maybeSingle(),
          admin
            .from("students")
            .select("id,school_id")
            .eq("id", student_id)
            .eq("school_id", school_id)
            .maybeSingle(),
          admin
            .from("fees")
            .select("id,school_id,montant_gnf,echeance,libelle")
            .eq("id", fee_id)
            .eq("school_id", school_id)
            .maybeSingle(),
        ]);
      if (!school || !student || !fee) return null;
      const { data: payments } = await admin
        .from("payments")
        .select("montant_gnf")
        .eq("school_id", school_id)
        .eq("student_id", student_id)
        .eq("fee_id", fee_id)
        .in("validation_status", ["validated", "legacy"]);
      const paid = (payments ?? []).reduce(
        (sum, row) => sum + (row.montant_gnf as number),
        0
      );
      return {
        school_id,
        school_slug: school.slug as string,
        school_name: school.name as string,
        student_id,
        fee_id,
        reference: `FEE-${fee_id.slice(0, 8).toUpperCase()}`,
        due_amount_gnf: fee.montant_gnf as number,
        paid_amount_gnf: paid,
        due_date: (fee.echeance as string | null) ?? "",
      };
    },
    hasInFlightTransaction: async ({ school_id, student_id, fee_id }) => {
      const { data } = await admin
        .from("orange_money_sandbox_transactions")
        .select("id")
        .eq("school_id", school_id)
        .eq("student_id", student_id)
        .eq("fee_id", fee_id)
        .in("status", ["pending", "confirmed"])
        .limit(1)
        .maybeSingle();
      return data !== null;
    },
    insertTransaction: async (tx) => {
      const { data, error } = await admin
        .from("orange_money_sandbox_transactions")
        .insert({ ...tx, mode: "sandbox" })
        .select(TX_COLUMNS)
        .single();
      if (error || !data) {
        throw new Error(
          error?.code === "42P01" || error?.code === "PGRST205"
            ? "fonctionnalite_non_deployee"
            : "transaction_non_enregistree"
        );
      }
      return data as unknown as SandboxTxRow;
    },
    getTransaction: async (schoolId, transactionId) => {
      const { data } = await admin
        .from("orange_money_sandbox_transactions")
        .select(TX_COLUMNS)
        .eq("school_id", schoolId)
        .eq("transaction_id", transactionId)
        .maybeSingle();
      return (data as unknown as SandboxTxRow | null) ?? null;
    },
    updateTransaction: async (id, patch) => {
      const { error } = await admin
        .from("orange_money_sandbox_transactions")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw new Error("transaction_non_mise_a_jour");
    },
    claimWebhookEvent: async ({ event_id, school_id, transaction_id }) => {
      const { error } = await admin
        .from("orange_money_webhook_events")
        .insert({ event_id, school_id, transaction_id });
      if (!error) return true;
      if (error.code === "23505") return false;
      throw new Error("anti_rejeu_indisponible");
    },
    recordValidatedPayment: async ({ tx, receipt }) => {
      // Idempotence comptable : la référence fournisseur sandbox ne
      // crédite qu'un paiement par école (index unique en base).
      const { data: existing } = await admin
        .from("payments")
        .select("id")
        .eq("school_id", tx.school_id)
        .eq("provider_reference", tx.provider_reference)
        .maybeSingle();
      let paymentId = existing?.id as string | undefined;
      if (!paymentId) {
        const { data: inserted, error: insertError } = await admin
          .from("payments")
          .insert({
            school_id: tx.school_id,
            student_id: tx.student_id,
            fee_id: tx.fee_id,
            montant_gnf: tx.amount_gnf,
            recu_le: receipt.validated_at.slice(0, 10),
            note: "Orange Money SANDBOX — simulation, aucun argent réel",
            provider_reference: tx.provider_reference,
            proof_status: "provider_confirmed",
            recorded_by: tx.initiated_by,
            validation_status: "pending",
          })
          .select("id")
          .single();
        if (insertError || !inserted) {
          // Course perdue contre un webhook concurrent : relire.
          const { data: raced } = await admin
            .from("payments")
            .select("id")
            .eq("school_id", tx.school_id)
            .eq("provider_reference", tx.provider_reference)
            .maybeSingle();
          if (!raced) throw new Error("ecriture_comptable_impossible");
          paymentId = raced.id as string;
        } else {
          paymentId = inserted.id as string;
        }
      }
      // Validation par l'acteur humain ayant initié la simulation :
      // le garde-fou base (pending -> validated, validated_by requis)
      // et son journal d'audit s'appliquent sans affaiblissement.
      const { error: validateError } = await admin
        .from("payments")
        .update({
          validation_status: "validated",
          validated_by: tx.initiated_by,
          validated_at: receipt.validated_at,
        })
        .eq("id", paymentId)
        .eq("school_id", tx.school_id)
        .eq("validation_status", "pending");
      if (validateError) throw new Error("validation_comptable_impossible");

      const { error: receiptError } = await admin
        .from("payment_receipts")
        .insert({
          school_id: tx.school_id,
          payment_id: paymentId,
          reference: receipt.reference,
          content_hash: receipt.sha256,
          version: 1,
          issued_by: tx.initiated_by,
        });
      if (receiptError && receiptError.code !== "23505") {
        throw new Error("emission_recu_impossible");
      }
      await admin.from("audit_logs").insert({
        actor_id: tx.initiated_by,
        actor_role: "sandbox",
        action: "INSERT",
        entity_table: "orange_money_sandbox_transactions",
        entity_id: tx.id,
        school_id: tx.school_id,
        new_data: {
          mode: "sandbox",
          transaction_id: tx.transaction_id,
          provider_reference: tx.provider_reference,
          amount_gnf: tx.amount_gnf,
          payment_id: paymentId,
          receipt_reference: receipt.reference,
        },
        reason: "Rapprochement Orange Money sandbox — aucun argent réel",
      });
      return { payment_id: paymentId, receipt_reference: receipt.reference };
    },
    notifyPaymentValidated: async ({ tx, fee, event }) => {
      const { data: members } = await admin
        .from("school_memberships")
        .select("user_id")
        .eq("school_id", tx.school_id)
        .eq("status", "active")
        // Finances individuelles : comptabilité seule, jamais direction.
        .in("role", ["accountant"]);
      for (const member of members ?? []) {
        await emitNotificationFromServer({
          schoolId: tx.school_id,
          schoolSlug: fee.school_slug,
          recipientUserId: member.user_id as string,
          event: {
            event_code: event.event_code,
            dedupe_key: event.dedupe_key,
            payload: event.payload,
            action_path: event.action_path,
          },
        });
      }
    },
  };
}

export async function initiateSandboxFromServer(input: {
  schoolId: string;
  schoolSlug: string;
  studentId: string;
  feeId: string;
  amountGnf: number;
  initiatedBy: string;
  newTransactionId: () => string;
}): Promise<InitiateResult> {
  const config = readSandboxConfig();
  if (!config.ok) return { ok: false, error: config.error };
  return initiateSandboxTransaction(buildDeps(createSupabaseAdmin()), {
    mode: config.mode,
    ...input,
  });
}

export async function confirmSandboxWebhookFromServer(input: {
  signatureHeader: string;
  body: string;
  nowSeconds: number;
}): Promise<WebhookResult> {
  const config = readSandboxConfig();
  if (!config.ok) return { ok: false, error: config.error };
  return confirmSandboxWebhook(buildDeps(createSupabaseAdmin()), {
    mode: config.mode,
    secret: config.secret,
    ...input,
  });
}
