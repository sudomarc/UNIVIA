import "server-only";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import {
  emitNotificationEvent,
  processNotificationOutbox,
  type DueOutboxRow,
  type EmitResult,
  type WorkerSummary,
} from "@/lib/notification-emit";
import type { NotificationEventInput } from "@/lib/notification-events";

/**
 * Adaptateurs Supabase (service_role, serveur uniquement) pour
 * l'émission et le worker de l'outbox de notifications (#221).
 * Aucun fournisseur e-mail configuré : sendEmail reste null, le canal
 * e-mail est supprimé et journalisé, jamais envoyé.
 */

export async function emitNotificationFromServer(input: {
  schoolId: string;
  schoolSlug: string;
  recipientUserId: string;
  event: NotificationEventInput;
}): Promise<EmitResult> {
  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch {
    return { ok: false, error: "outbox_indisponible" };
  }
  return emitNotificationEvent(
    {
      getPreferences: async (userId) => {
        const { data } = await admin
          .from("user_notification_preferences")
          .select("in_app_enabled,email_enabled")
          .eq("user_id", userId)
          .maybeSingle();
        return {
          in_app_enabled: data?.in_app_enabled ?? true,
          email_enabled: data?.email_enabled ?? true,
        };
      },
      insertOutbox: async (rows) => {
        const { data, error } = await admin
          .from("notification_outbox")
          .upsert(rows, {
            onConflict:
              "school_id,recipient_user_id,event_code,dedupe_key,channel",
            ignoreDuplicates: true,
          })
          .select("id");
        if (error) {
          throw new Error(
            error.code === "42P01" || error.code === "PGRST205"
              ? "fonctionnalite_non_deployee"
              : "outbox_indisponible"
          );
        }
        return { inserted: (data ?? []).length };
      },
    },
    input
  );
}

export async function processNotificationOutboxFromServer(input: {
  schoolId: string;
  limit?: number;
}): Promise<WorkerSummary> {
  const admin = createSupabaseAdmin();
  return processNotificationOutbox(
    {
      listDue: async (nowIso, limit) => {
        const { data, error } = await admin
          .from("notification_outbox")
          .select("id,channel,status,attempts,payload,action_path")
          .eq("school_id", input.schoolId)
          .in("status", ["queued", "failed"])
          .or(`next_attempt_at.is.null,next_attempt_at.lte.${nowIso}`)
          .order("created_at", { ascending: true })
          .limit(limit);
        if (error) {
          throw new Error(
            error.code === "42P01" || error.code === "PGRST205"
              ? "fonctionnalite_non_deployee"
              : "outbox_indisponible"
          );
        }
        return (data ?? []) as DueOutboxRow[];
      },
      recordAttempt: async (attempt) => {
        const { error } = await admin
          .from("notification_delivery_attempts")
          .insert(attempt);
        // Journal append-only : un rejeu du même numéro est sans effet.
        if (error && error.code !== "23505") {
          throw new Error("journal_indisponible");
        }
      },
      updateOutbox: async (id, patch) => {
        const { error } = await admin
          .from("notification_outbox")
          .update({ ...patch, updated_at: new Date().toISOString() })
          .eq("id", id)
          .eq("school_id", input.schoolId);
        if (error) throw new Error("outbox_indisponible");
      },
      sendEmail: null,
    },
    { limit: input.limit }
  );
}
