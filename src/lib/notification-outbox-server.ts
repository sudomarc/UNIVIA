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
import { createSimulatedProvider } from "@/lib/notification-delivery";
import {
  enqueueSimulatedMessageRow,
  processSimulatedMessageRows,
  type EnqueueMessageResult,
  type MessageWorkerSummary,
} from "@/lib/notification-message";

/**
 * Adaptateurs Supabase (service_role, serveur uniquement) pour
 * l'émission et le worker de l'outbox de notifications (#221/#586).
 * Aucun fournisseur réel configuré : l'e-mail est supprimé et
 * journalisé, WhatsApp/SMS passent par le fournisseur simulé
 * (`provider: "simulated"`, `real_send: false`, statut `simulated`),
 * jamais présentés comme envoyés. Envoi réel uniquement après
 * décision fournisseur/coût de Patrick (#221).
 */

type Admin = ReturnType<typeof createSupabaseAdmin>;

function isMissingTable(error: { code?: string } | null): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

async function insertOutboxRows(
  admin: Admin,
  rows: Record<string, unknown>[]
): Promise<{ inserted: number }> {
  const { data, error } = await admin
    .from("notification_outbox")
    .upsert(rows, {
      onConflict: "school_id,recipient_user_id,event_code,dedupe_key,channel",
      ignoreDuplicates: true,
    })
    .select("id");
  if (error) {
    throw new Error(
      isMissingTable(error) ? "fonctionnalite_non_deployee" : "outbox_indisponible"
    );
  }
  return { inserted: (data ?? []).length };
}

async function getMessagePreferences(admin: Admin, userId: string) {
  const { data } = await admin
    .from("user_notification_preferences")
    .select("phone_e164,whatsapp_enabled,sms_enabled,opted_out_events")
    .eq("user_id", userId)
    .maybeSingle();
  return {
    phone: (data?.phone_e164 as string | null) ?? null,
    // Décision Patrick 2026-12-30 (#221) : WhatsApp d'abord, SMS secours,
    // activés par défaut ; sans numéro explicite, suppression journalisée.
    whatsapp_enabled: data?.whatsapp_enabled ?? true,
    sms_enabled: data?.sms_enabled ?? true,
    opted_out_events: (data?.opted_out_events as string[] | null) ?? [],
  };
}

export type EmitFromServerResult = EmitResult & {
  message?: EnqueueMessageResult;
};

export async function emitNotificationFromServer(input: {
  schoolId: string;
  schoolSlug: string;
  recipientUserId: string;
  event: NotificationEventInput;
}): Promise<EmitFromServerResult> {
  let admin: Admin;
  try {
    admin = createSupabaseAdmin();
  } catch {
    return { ok: false, error: "outbox_indisponible" };
  }
  const result = await emitNotificationEvent(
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
      insertOutbox: (rows) =>
        insertOutboxRows(admin, rows as unknown as Record<string, unknown>[]),
    },
    input
  );
  if (!result.ok) return result;
  // Canal WhatsApp/SMS simulé (#586) : même événement confirmé, même
  // déduplication, destinataire autorisé tenant + rôle. Un échec du
  // canal message ne remet jamais en cause l'in-app déjà en file.
  const message = await enqueueSimulatedMessageRow(
    {
      lookupMemberRole: async (schoolId, userId) => {
        const { data } = await admin
          .from("school_memberships")
          .select("role")
          .eq("school_id", schoolId)
          .eq("user_id", userId)
          .eq("status", "active")
          .maybeSingle();
        return (data?.role as string | null) ?? null;
      },
      isCandidateOfSchool: async (schoolId, userId) => {
        const { data } = await admin
          .from("applications")
          .select("id")
          .eq("school_id", schoolId)
          .eq("candidate_id", userId)
          .limit(1)
          .maybeSingle();
        return data !== null;
      },
      getMessagePreferences: (userId) => getMessagePreferences(admin, userId),
      insertOutbox: (rows) =>
        insertOutboxRows(admin, rows as unknown as Record<string, unknown>[]),
    },
    input
  );
  return { ...result, message };
}

export type OutboxWorkerSummary = WorkerSummary & {
  message: MessageWorkerSummary;
};

export async function processNotificationOutboxFromServer(input: {
  schoolId: string;
  limit?: number;
}): Promise<OutboxWorkerSummary> {
  const admin = createSupabaseAdmin();
  const recordAttempt = async (attempt: Record<string, unknown>) => {
    const { error } = await admin
      .from("notification_delivery_attempts")
      .insert(attempt);
    // Journal append-only : un rejeu du même numéro est sans effet.
    if (error && error.code !== "23505") {
      throw new Error(
        isMissingTable(error) ? "fonctionnalite_non_deployee" : "journal_indisponible"
      );
    }
  };
  const updateOutbox = async (id: string, patch: Record<string, unknown>) => {
    const { error } = await admin
      .from("notification_outbox")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("school_id", input.schoolId);
    if (error) throw new Error("outbox_indisponible");
  };

  const summary = await processNotificationOutbox(
    {
      listDue: async (nowIso, limit) => {
        const { data, error } = await admin
          .from("notification_outbox")
          .select("id,channel,status,attempts,payload,action_path")
          .eq("school_id", input.schoolId)
          .in("channel", ["in_app", "email"])
          .in("status", ["queued", "failed"])
          .or(`next_attempt_at.is.null,next_attempt_at.lte.${nowIso}`)
          .order("created_at", { ascending: true })
          .limit(limit);
        if (error) {
          throw new Error(
            isMissingTable(error)
              ? "fonctionnalite_non_deployee"
              : "outbox_indisponible"
          );
        }
        return (data ?? []) as DueOutboxRow[];
      },
      recordAttempt: (attempt) =>
        recordAttempt({
          ...attempt,
          channel: attempt.outcome === "suppressed" ? "email" : "in_app",
          provider: attempt.outcome === "suppressed" ? "email" : "in_app",
          real_send: false,
        }),
      updateOutbox: (id, patch) => updateOutbox(id, { ...patch }),
      sendEmail: null,
    },
    { limit: input.limit }
  );

  const provider = createSimulatedProvider();
  const message = await processSimulatedMessageRows(
    {
      listDue: async (schoolId, nowIso, limit) => {
        const { data, error } = await admin
          .from("notification_outbox")
          .select(
            "id,school_id,recipient_user_id,event_code,dedupe_key,channel,attempts,payload,action_path"
          )
          .eq("school_id", schoolId)
          .in("channel", ["whatsapp", "sms"])
          .in("status", ["queued", "failed"])
          .or(`next_attempt_at.is.null,next_attempt_at.lte.${nowIso}`)
          .order("created_at", { ascending: true })
          .limit(limit);
        if (error) {
          throw new Error(
            isMissingTable(error)
              ? "fonctionnalite_non_deployee"
              : "outbox_indisponible"
          );
        }
        return data ?? [];
      },
      getTenant: async (schoolId) => {
        const { data } = await admin
          .from("schools")
          .select("slug,name")
          .eq("id", schoolId)
          .maybeSingle();
        return data
          ? { school_slug: data.slug as string, school_name: data.name as string }
          : null;
      },
      getMessagePreferences: (userId) => getMessagePreferences(admin, userId),
      recordAttempt: (attempt) => recordAttempt({ ...attempt }),
      updateOutbox: (id, patch) => updateOutbox(id, { ...patch }),
      insertOutbox: (rows) =>
        insertOutboxRows(admin, rows as unknown as Record<string, unknown>[]),
      send: provider.send,
    },
    { schoolId: input.schoolId, limit: input.limit }
  );

  return { ...summary, message };
}
