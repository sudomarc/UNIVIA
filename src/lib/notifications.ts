import "server-only";

import { createServerSupabase } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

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
type SupportTemplateRule = {
  roles: readonly string[];
  recipient: "self" | "school_member";
  priority: NotificationPriority;
  actionLabel: string;
  dataKeys: readonly string[];
};

const SUPPORT_NOTIFICATION_RULES: Record<string, SupportTemplateRule> = {
  "support.ticket.created": {
    roles: ["director", "admin", "registrar", "accountant", "teacher", "admissions"],
    recipient: "self",
    priority: "normal",
    actionLabel: "Voir le support",
    dataKeys: ["reference", "status"],
  },
  "support.ticket.status_changed": {
    roles: ["director", "admin"],
    recipient: "school_member",
    priority: "normal",
    actionLabel: "Voir le support",
    dataKeys: ["reference", "status", "from_status", "to_status"],
  },
  "support.incident.created": {
    roles: ["director", "admin"],
    recipient: "self",
    priority: "high",
    actionLabel: "Voir l'incident",
    dataKeys: ["reference", "severity"],
  },
  "support.incident.status_changed": {
    roles: ["director", "admin"],
    recipient: "self",
    priority: "high",
    actionLabel: "Voir l'incident",
    dataKeys: ["reference", "status", "from_status", "to_status"],
  },
};

/**
 * Envoie une notification support après validation serveur de l'acteur,
 * du tenant, du destinataire, du template et du canal. La RPC est service-role-only.
 */
export async function sendNotification(
  accessToken: string,
  params: {
    userId: string;
    templateCode: string;
    data?: Record<string, unknown>;
    channels?: NotificationChannel[];
    priority?: NotificationPriority;
    schoolId: string;
    schoolSlug: string;
    actionUrl?: string;
    actionLabel?: string;
    threadId?: string;
  }
): Promise<{ notificationId: string | null; error?: string }> {
  if (!accessToken || !params.schoolId || !/^[a-z0-9-]{1,80}$/.test(params.schoolSlug)) {
    return { notificationId: null, error: "contexte_invalide" };
  }

  const rule = SUPPORT_NOTIFICATION_RULES[params.templateCode];
  if (!rule) return { notificationId: null, error: "template_non_autorise" };

  const channels = params.channels ?? ["in_app"];
  if (channels.length !== 1 || channels[0] !== "in_app") {
    return { notificationId: null, error: "canal_non_autorise" };
  }
  if ((params.priority ?? rule.priority) !== rule.priority) {
    return { notificationId: null, error: "priorite_non_autorisee" };
  }
  if ((params.actionLabel ?? rule.actionLabel) !== rule.actionLabel) {
    return { notificationId: null, error: "action_non_autorisee" };
  }
  if ((params.actionUrl ?? `/${params.schoolSlug}/support`) !== `/${params.schoolSlug}/support`) {
    return { notificationId: null, error: "url_action_non_autorisee" };
  }
  if (params.threadId) return { notificationId: null, error: "thread_non_autorise" };

  const data = params.data ?? {};
  const keys = Object.keys(data);
  if (
    keys.some((key) => !rule.dataKeys.includes(key)) ||
    keys.length !== rule.dataKeys.length ||
    Buffer.byteLength(JSON.stringify(data), "utf8") > 2048 ||
    Object.values(data).some((value) => typeof value !== "string" || value.length > 200)
  ) {
    return { notificationId: null, error: "donnees_notification_invalides" };
  }

  const callerClient = createServerSupabase(accessToken);
  const { data: { user }, error: userError } = await callerClient.auth.getUser(accessToken);
  if (userError || !user) return { notificationId: null, error: "session_invalide" };

  const { data: membership, error: membershipError } = await callerClient
    .from("school_memberships")
    .select("school_id,role,status")
    .eq("user_id", user.id)
    .maybeSingle();
  if (
    membershipError ||
    !membership ||
    membership.status !== "active" ||
    membership.school_id !== params.schoolId ||
    !rule.roles.includes(membership.role)
  ) {
    return { notificationId: null, error: "permission_notification_refusee" };
  }

  if (rule.recipient === "self" && params.userId !== user.id) {
    return { notificationId: null, error: "destinataire_non_autorise" };
  }
  if (rule.recipient === "school_member" && !["director", "admin"].includes(membership.role)) {
    return { notificationId: null, error: "permission_notification_refusee" };
  }

  const admin = createSupabaseAdmin();
  const { data: recipient, error: recipientError } = await admin
    .from("school_memberships")
    .select("user_id")
    .eq("school_id", params.schoolId)
    .eq("user_id", params.userId)
    .eq("status", "active")
    .maybeSingle();
  if (recipientError || !recipient) {
    return { notificationId: null, error: "destinataire_hors_tenant" };
  }

  const { data: notificationId, error } = await admin.rpc("send_notification", {
    p_user_id: params.userId,
    p_template_code: params.templateCode,
    p_data: data,
    p_channels: channels,
    p_priority: rule.priority,
    p_school_id: params.schoolId,
    p_action_url: `/${params.schoolSlug}/support`,
    p_action_label: rule.actionLabel,
    p_thread_id: null,
  });

  if (error) return { notificationId: null, error: error.message };
  return { notificationId, error: undefined };
}

/**
 * Envoie une notification à plusieurs utilisateurs du même tenant.
 */
export async function sendNotificationBatch(
  accessToken: string,
  params: {
    userIds: string[];
    templateCode: string;
    data?: Record<string, unknown>;
    channels?: NotificationChannel[];
    priority?: NotificationPriority;
    schoolId: string;
    schoolSlug: string;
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
      schoolSlug: params.schoolSlug,
      actionUrl: params.actionUrl,
      actionLabel: params.actionLabel,
    });

    if (result.notificationId) sent++;
    else failed.push(userId);
  }

  return { sent, failed };
}

/**
 * Journalise un événement d'un utilisateur après validation du JWT et du tenant.
 * Les écritures passent par service_role ; les appels clients directs sont interdits.
 */
export async function logSystemEvent(
  accessToken: string,
  params: {
    eventType: string;
    category: EventCategory;
    severity?: "debug" | "info" | "warning" | "error" | "critical";
    actorId?: string;
    actorType?: "user" | "system" | "service" | "webhook" | "scheduled";
    schoolId: string;
    message: string;
    details?: Record<string, unknown>;
    correlationId?: string;
    causationId?: string;
  }
): Promise<{ eventId: string | null; error?: string }> {
  if (
    !accessToken ||
    !params.schoolId ||
    !params.eventType.trim() ||
    params.eventType.length > 120 ||
    !params.message.trim() ||
    params.message.length > 1000 ||
    (params.actorId && params.actorId.length > 64) ||
    (params.actorType && params.actorType !== "user") ||
    Buffer.byteLength(JSON.stringify(params.details ?? {}), "utf8") > 4096
  ) {
    return { eventId: null, error: "evenement_invalide" };
  }

  const callerClient = createServerSupabase(accessToken);
  const { data: { user }, error: userError } = await callerClient.auth.getUser(accessToken);
  if (userError || !user || (params.actorId && params.actorId !== user.id)) {
    return { eventId: null, error: "session_invalide" };
  }

  const { data: membership, error: membershipError } = await callerClient
    .from("school_memberships")
    .select("school_id,status")
    .eq("user_id", user.id)
    .maybeSingle();
  if (membershipError || !membership || membership.status !== "active" || membership.school_id !== params.schoolId) {
    return { eventId: null, error: "tenant_invalide" };
  }

  const admin = createSupabaseAdmin();
  const { data: eventId, error } = await admin.rpc("log_system_event", {
    p_event_type: params.eventType,
    p_category: params.category,
    p_severity: params.severity ?? "info",
    p_actor_id: user.id,
    p_actor_type: "user",
    p_school_id: params.schoolId,
    p_message: params.message,
    p_details: params.details ?? {},
    p_correlation_id: params.correlationId ?? null,
    p_causation_id: params.causationId ?? null,
  });

  if (error) return { eventId: null, error: error.message };
  return { eventId, error: undefined };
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

  const { data: { user }, error: userError } = await supabase.auth.getUser(accessToken);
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
      ...prefs,
      user_id: user.id,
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