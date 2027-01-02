"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type CSSProperties } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";

type NotificationRow = {
  id: string;
  template_code: string;
  title: string;
  body: string;
  channel: "in_app" | "email" | "push" | "sms";
  priority: "low" | "normal" | "high" | "urgent";
  status: string;
  data: Record<string, unknown> | null;
  action_url: string | null;
  action_label: string | null;
  thread_id: string | null;
  sent_at: string | null;
  read_at: string | null;
  created_at: string;
};

type Preferences = {
  user_id: string;
  school_id: string | null;
  in_app_enabled: boolean;
  email_enabled: boolean;
  push_enabled: boolean;
  sms_enabled: boolean;
  whatsapp_enabled: boolean;
  category_preferences: Record<string, { enabled: boolean; channels: ("in_app" | "email" | "push" | "sms")[] }>;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  digest_frequency: "none" | "daily" | "weekly";
};

type Filter = "all" | "unread" | "read" | "archived";
type Tab = "inbox" | "preferences";

const PAGE_SIZE = 25;
const CHANNEL_LABEL: Record<NotificationRow["channel"], string> = {
  in_app: "Application",
  email: "E-mail",
  push: "Push",
  sms: "SMS",
};
const PRIORITY_LABEL: Record<NotificationRow["priority"], string> = {
  low: "Faible",
  normal: "Normale",
  high: "Haute",
  urgent: "Urgente",
};
const ERROR_LABEL: Record<string, string> = {
  session_requise: "Votre session a expiré. Reconnectez-vous.",
  notifications_indisponibles: "Les notifications ne sont pas disponibles.",
  action_ou_ids_invalides: "L'action demandée est invalide.",
  action_impossible: "La mise à jour des notifications a échoué.",
  preferences_indisponibles: "Les préférences ne sont pas disponibles.",
  mise_a_jour_impossible: "Les préférences n'ont pas pu être enregistrées.",
  aucune_modification: "Aucune modification à enregistrer.",
};

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (body as { error?: string }).error ?? "erreur";
    throw new Error(ERROR_LABEL[code] ?? "Une erreur est survenue. Réessayez.");
  }
  return body as T;
}

function dateLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date indisponible";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Conakry",
  }).format(date);
}

function safeActionUrl(value: string | null): string | null {
  if (!value) return null;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function isUnread(notification: NotificationRow): boolean {
  return notification.status !== "read" && notification.status !== "archived";
}

export default function NotificationCenter() {
  const [tab, setTab] = useState<Tab>("inbox");
  const [filter, setFilter] = useState<Filter>("all");
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [total, setTotal] = useState(0);
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [preferencesLoading, setPreferencesLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await readJson<{ notifications: NotificationRow[]; total: number }>(
        await fetch(`/api/notifications?limit=${PAGE_SIZE}&offset=0`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setNotifications(result.notifications);
      setTotal(result.total);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "notifications_indisponibles");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadPreferences = useCallback(async () => {
    setPreferencesLoading(true);
    try {
      const result = await readJson<{ preferences: Preferences }>(
        await fetch("/api/notifications/preferences", {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setPreferences(result.preferences);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "preferences_indisponibles");
    } finally {
      setPreferencesLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadNotifications();
      void loadPreferences();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadNotifications, loadPreferences]);

  const filteredNotifications = useMemo(() => notifications.filter((notification) => {
    if (filter === "unread") return isUnread(notification);
    if (filter === "read") return notification.status === "read";
    if (filter === "archived") return notification.status === "archived";
    return true;
  }), [filter, notifications]);

  const unreadIds = useMemo(
    () => notifications.filter(isUnread).map((notification) => notification.id),
    [notifications]
  );
  const visibleUnreadIds = useMemo(
    () => filteredNotifications.filter(isUnread).map((notification) => notification.id),
    [filteredNotifications]
  );

  async function updateNotifications(action: "read" | "archive", ids: string[]) {
    if (!ids.length || busy) return;
    setBusy(true);
    setBusyId(ids.length === 1 ? ids[0] : "bulk");
    setError("");
    setNotice("");
    const snapshot = notifications;
    const now = new Date().toISOString();
    setNotifications((items) => items.map((item) => ids.includes(item.id)
      ? { ...item, status: action === "read" ? "read" : "archived", read_at: action === "read" ? now : item.read_at }
      : item
    ));
    try {
      await readJson(await fetch("/api/notifications", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ids }),
      }));
      setNotice(action === "read"
        ? ids.length === 1 ? "Notification marquée comme lue." : "Notifications marquées comme lues."
        : "Notification archivée.");
    } catch (cause) {
      setNotifications(snapshot);
      setError(cause instanceof Error ? cause.message : "action_impossible");
    } finally {
      setBusy(false);
      setBusyId(null);
    }
  }

  async function loadMore() {
    if (loading || notifications.length >= total) return;
    setLoading(true);
    setError("");
    try {
      const result = await readJson<{ notifications: NotificationRow[]; total: number }>(
        await fetch(`/api/notifications?limit=${PAGE_SIZE}&offset=${notifications.length}`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setNotifications((items) => [...items, ...result.notifications]);
      setTotal(result.total);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "notifications_indisponibles");
    } finally {
      setLoading(false);
    }
  }

  async function savePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preferences || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await readJson(await fetch("/api/notifications/preferences", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          in_app_enabled: preferences.in_app_enabled,
          email_enabled: preferences.email_enabled,
          push_enabled: preferences.push_enabled,
          sms_enabled: preferences.sms_enabled,
          whatsapp_enabled: preferences.whatsapp_enabled,
          category_preferences: preferences.category_preferences,
          quiet_hours_start: preferences.quiet_hours_start || null,
          quiet_hours_end: preferences.quiet_hours_end || null,
          digest_frequency: preferences.digest_frequency,
        }),
      }));
      setNotice("Préférences enregistrées.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "mise_a_jour_impossible");
    } finally {
      setBusy(false);
    }
  }

  const changePreference = <K extends keyof Preferences>(key: K, value: Preferences[K]) => {
    setPreferences((current) => current ? { ...current, [key]: value } : current);
  };

  return (
    <section className={styles.manager} aria-label="Centre de notifications">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Notifications</h2>
          {unreadIds.length ? <p className={styles.lead}>{unreadIds.length} non lue{unreadIds.length > 1 ? "s" : ""}</p> : null}
        </div>
        <div className={styles.headerActions}>
          <ActionMenu label="Plus d'actions" items={[{ label: "Actualiser", disabled: loading || busy, onSelect: () => void loadNotifications() }]} />
          {visibleUnreadIds.length ? (
            <button type="button" className={styles.button} onClick={() => void updateNotifications("read", visibleUnreadIds)} disabled={busy}>Tout marquer lu</button>
          ) : null}
        </div>
      </div>
      <div className={styles.tabList} role="tablist" aria-label="Notifications et préférences">
        <button type="button" role="tab" aria-selected={tab === "inbox"} className={tab === "inbox" ? styles.tabActive : styles.tab} onClick={() => setTab("inbox")}>
          Notifications
          {unreadIds.length ? <span className={styles.tabCount}>{unreadIds.length}</span> : null}
        </button>
        <button type="button" role="tab" aria-selected={tab === "preferences"} className={tab === "preferences" ? styles.tabActive : styles.tab} onClick={() => setTab("preferences")}>
          Préférences
        </button>
      </div>

      {error ? (
        <div className={styles.noticeRow}>
          <p className={styles.error} role="alert">{error}</p>
          <button type="button" className={styles.buttonSecondary} disabled={loading} onClick={() => void loadNotifications()}>Réessayer</button>
        </div>
      ) : null}
      {notice ? <p className={styles.success} role="status">{notice}</p> : null}

      {tab === "inbox" ? (
        <div className={styles.manager}>
          <div className={styles.toolbar}>
            <label className={styles.field}>
              Afficher
              <select className={styles.select} value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
                <option value="all">Toutes</option>
                <option value="unread">Non lues</option>
                <option value="read">Lues</option>
                <option value="archived">Archivées</option>
              </select>
            </label>
          </div>

          <div className={styles.panel}><div className={styles.notificationList}>
            {filteredNotifications.map((notification, index) => (
              <article className={`${notification.status === "read" || notification.status === "archived" ? styles.notificationItem : `${styles.notificationItem} ${styles.notificationUnread}`} u-cascade-row`} style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties} key={notification.id}>
                <div className={styles.notificationContent}>
                  <div className={styles.notificationHeading}>
                    <strong>{notification.title}</strong>
                    <span className={notification.priority === "urgent" || notification.priority === "high" ? styles.statusDanger : styles.status}>{PRIORITY_LABEL[notification.priority]}</span>
                  </div>
                  <p>{notification.body}</p>
                  <div className={styles.notificationMeta}>
                    <span>{dateLabel(notification.created_at)}</span>
                    <span>{CHANNEL_LABEL[notification.channel]}</span>
                    <span>{notification.status === "archived" ? "Archivée" : notification.status === "read" ? "Lue" : "Non lue"}</span>
                  </div>
                  {safeActionUrl(notification.action_url) && notification.action_label ? (
                    <a className={styles.notificationAction} href={safeActionUrl(notification.action_url)!}>{notification.action_label}</a>
                  ) : null}
                </div>
                <div className={styles.notificationActions}>
                  <ActionMenu
                    label={"Actions : " + notification.title}
                    items={[
                      ...(isUnread(notification) ? [{ label: "Marquer comme lue", disabled: busy, onSelect: () => void updateNotifications("read", [notification.id]) }] : []),
                      ...(notification.status !== "archived" ? [{ label: "Archiver", disabled: busyId === notification.id || busy, onSelect: () => void updateNotifications("archive", [notification.id]) }] : []),
                    ]}
                  />
                </div>
              </article>
            ))}
            {!loading && !filteredNotifications.length ? (
              <EmptyState title="Rien ici" description="Aucune notification dans cette catégorie." />
            ) : null}
            {loading && !notifications.length ? (
              <div className={styles.skeletonList} role="status" aria-label="Chargement des notifications">
                {[0, 1, 2].map((row) => (
                  <div key={row} className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
                ))}
              </div>
            ) : null}
          </div></div>

          {notifications.length < total ? (
            <div className={styles.actions}>
              <button type="button" className={styles.buttonSecondary} onClick={() => void loadMore()} disabled={loading}>
                Afficher plus ({notifications.length} / {total})
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <article className={styles.panel}>
          <div className={styles.panelHeader}>
            <h2 className={styles.panelTitle}>Préférences</h2>
          </div>
          {preferencesLoading || !preferences ? (
            <div className={styles.skeletonList} role="status" aria-label="Chargement des notifications"><div className={styles.skeletonRow}><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div></div>
          ) : (
            <form onSubmit={savePreferences} className={styles.manager} style={{ marginTop: 16 }}>
              <div className={styles.preferenceGroup}>
                <h3>Canaux</h3>
                {([
                  ["in_app_enabled", "Dans l'application"],
                  ["email_enabled", "E-mail"],
                  ["push_enabled", "Notifications push"],
                  ["whatsapp_enabled", "WhatsApp (canal principal, simulé)"],
                  ["sms_enabled", "SMS (secours, simulé)"],
                ] as const).map(([key, label]) => (
                  <label className={styles.preferenceRow} key={key}>
                    <span>{label}</span>
                    <input type="checkbox" checked={preferences[key]} onChange={(event) => changePreference(key, event.target.checked)} />
                  </label>
                ))}
              </div>
              <div className={styles.preferenceGroup}>
                <h3>Catégories</h3>
                {Object.entries(preferences.category_preferences ?? {}).map(([category, preference]) => (
                  <div className={styles.categoryPreference} key={category}>
                    <label className={styles.preferenceRow}>
                      <span>{category.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase())}</span>
                      <input
                        type="checkbox"
                        checked={preference.enabled}
                        onChange={(event) => changePreference("category_preferences", {
                          ...preferences.category_preferences,
                          [category]: { ...preference, enabled: event.target.checked },
                        })}
                      />
                    </label>
                    <div className={styles.categoryChannels}>
                      {(["in_app", "email", "push", "sms"] as const).map((channel) => (
                        <label className={styles.channelPreference} key={channel}>
                          <input
                            type="checkbox"
                            checked={preference.channels.includes(channel)}
                            onChange={(event) => {
                              const channels = event.target.checked
                                ? [...preference.channels, channel]
                                : preference.channels.filter((item) => item !== channel);
                              changePreference("category_preferences", {
                                ...preferences.category_preferences,
                                [category]: { ...preference, channels },
                              });
                            }}
                          />
                          <span>{CHANNEL_LABEL[channel]}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
                {!Object.keys(preferences.category_preferences ?? {}).length ? (
                  <p className={styles.empty}>Aucune préférence de catégorie n&apos;est configurée pour ce compte.</p>
                ) : null}
              </div>
              <div className={styles.formGrid}>
                <label className={styles.field}>Début des heures silencieuses
                  <input className={styles.input} type="time" value={preferences.quiet_hours_start ?? ""} onChange={(event) => changePreference("quiet_hours_start", event.target.value || null)} />
                </label>
                <label className={styles.field}>Fin des heures silencieuses
                  <input className={styles.input} type="time" value={preferences.quiet_hours_end ?? ""} onChange={(event) => changePreference("quiet_hours_end", event.target.value || null)} />
                </label>
                <label className={styles.field}>Fréquence du récapitulatif
                  <select className={styles.select} value={preferences.digest_frequency} onChange={(event) => changePreference("digest_frequency", event.target.value as Preferences["digest_frequency"])}>
                    <option value="none">Aucun</option>
                    <option value="daily">Quotidien</option>
                    <option value="weekly">Hebdomadaire</option>
                  </select>
                </label>
              </div>
              <div className={styles.actions}>
                <button type="submit" className={styles.button} disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
              </div>
            </form>
          )}
        </article>
      )}
    </section>
  );
}
