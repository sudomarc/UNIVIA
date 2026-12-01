"use server";

import { createServerSupabase } from "@/lib/auth";

/**
 * Types pour le système de notifications.
 */
export type NotificationChannel = "in_app" | "email" | "push" | "sms";
export type NotificationPriority = "low" | "normal" | "high" | "urgent";
export type EventCategory =
  | "academic"
  | "finance"
  | "admin"
  | "security"
  | "system"
  | "communication"
  | "attendance"
  | "payment"
  | "enrollment"
  | "schedule"
  | "grade"
  | "document";

/**
 * Envoie une notification à un utilisateur via la RPC send_notification.
 * Retourne l'ID de la notification créée (ou l'une d'elles si multi-canal).
 */
export async function sendNotification(
  accessToken: string,
  params: {
    userId: string;
    templateCode: string;
    data?: Record<string, unknown>;
    channels?: NotificationChannel[];
    priority?: NotificationPriority;
    schoolId?: string;
    actionUrl?: string;
    actionLabel?: string;
    threadId?: string;
  }
): Promise<{ notificationId: string | null; error?: string }> {
  const supabase = createServerSupabase(accessToken);

  const { data, error } = await supabase.rpc("send_notification", {
    p_user_id: params.userId,
    p_template_code: params.templateCode,
    p_data: params.data ?? {},
    p_channels: params.channels ?? ["in_app"],
    p_priority: params.priority ?? "normal",
    p_school_id: params.schoolId ?? null,
    p_action_url: params.actionUrl ?? null,
    p_action_label: params.actionLabel ?? null,
    p_thread_id: params.threadId ?? null,
  });

  if (error) {
    return { notificationId: null, error: error.message };
  }

  return { notificationId: data, error: undefined };
}

/**
 * Envoie une notification à plusieurs utilisateurs (batch).
 */
export async function sendNotificationBatch(
  accessToken: string,
  params: {
    userIds: string[];
    templateCode: string;
    data?: Record<string, unknown>;
    channels?: NotificationChannel[];
    priority?: NotificationPriority;
    schoolId?: string;
    actionUrl?: string;
    actionLabel?: string;
  }
): Promise<{ sent: number; failed: string[] }> {
  let sent = 0;
  const failed: string[] = [];

  for (const userId of params.userIds) {
    const result = await sendNotification(accessToken, {
      userId,
      templateCode: params.templateCode,
      data: params.data,
      channels: params.channels,
      priority: params.priority,
      schoolId: params.schoolId,
      actionUrl: params.actionUrl,
      actionLabel: params.actionLabel,
    });

    if (result.notificationId) {
      sent++;
    } else {
      failed.push(userId);
    }
  }

  return { sent, failed };
}

/**
 * Log un événement système via RPC.
 */
export async function logSystemEvent(
  accessToken: string,
  params: {
    eventType: string;
    category: EventCategory;
    severity?: "debug" | "info" | "warning" | "error" | "critical";
    actorId?: string;
    actorType?: "user" | "system" | "service" | "webhook" | "scheduled";
    schoolId?: string;
    message: string;
    details?: Record<string, unknown>;
    correlationId?: string;
    causationId?: string;
  }
): Promise<{ eventId: string | null; error?: string }> {
  const supabase = createServerSupabase(accessToken);

  const { data, error } = await supabase.rpc("log_system_event", {
    p_event_type: params.eventType,
    p_category: params.category,
    p_severity: params.severity ?? "info",
    p_actor_id: params.actorId ?? null,
    p_actor_type: params.actorType ?? "system",
    p_school_id: params.schoolId ?? null,
    p_message: params.message,
    p_details: params.details ?? {},
    p_correlation_id: params.correlationId ?? null,
    p_causation_id: params.causationId ?? null,
  });

  if (error) {
    return { eventId: null, error: error.message };
  }

  return { eventId: data, error: undefined };
}

/**
 * Types pour les préférences de notification.
 */
export interface UserNotificationPreferences {
  user_id: string;
  school_id: string | null;
  in_app_enabled: boolean;
  email_enabled: boolean;
  push_enabled: boolean;
  sms_enabled: boolean;
  category_preferences: Record<string, { enabled: boolean; channels: NotificationChannel[] }>;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  digest_frequency: "none" | "daily" | "weekly";
}

/**
 * Récupère les préférences de notification de l'utilisateur courant.
 */
export async function getUserNotificationPreferences(
  accessToken: string
): Promise<UserNotificationPreferences | null> {
  const supabase = createServerSupabase(accessToken);

  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return null;

  const { data, error } = await supabase
    .from("user_notification_preferences")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) return null;
  return data;
}

/**
 * Met à jour les préférences de notification de l'utilisateur courant.
 */
export async function updateUserNotificationPreferences(
  accessToken: string,
  prefs: Partial<Omit<UserNotificationPreferences, "user_id">>
): Promise<{ success: boolean; error?: string }> {
  const supabase = createServerSupabase(accessToken);

  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return { success: false, error: "session_requise" };
  }

  const { error } = await supabase
    .from("user_notification_preferences")
    .upsert({
      user_id: user.id,
      ...prefs,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });

  if (error) {
    return { success: false, error: error.message };
  }

  return { success: true };
}

/**
 * Marque une notification comme lue.
 */
export async function markNotificationRead(
  accessToken: string,
  notificationId: string
): Promise<{ success: boolean; error?: string }> {
  const supabase = createServerSupabase(accessToken);

  const { error } = await supabase
    .from("user_notifications")
    .update({
      status: "read",
      read_at: new Date().toISOString(),
    })
    .eq("id", notificationId);

  if (error) {
    return { success: false, error: error.message };
  }

  return { success: true };
}

/**
 * Archive une notification (suppression logique).
 */
export async function archiveNotification(
  accessToken: string,
  notificationId: string
): Promise<{ success: boolean; error?: string }> {
  const supabase = createServerSupabase(accessToken);

  const { error } = await supabase
    .from("user_notifications")
    .update({
      status: "archived",
    })
    .eq("id", notificationId);

  if (error) {
    return { success: false, error: error.message };
  }

  return { success: true };
}