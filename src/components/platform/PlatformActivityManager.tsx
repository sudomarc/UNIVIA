
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./PlatformConsole.module.css";

type EventRow = {
  id: string;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  entity_table: string;
  entity_id: string | null;
  created_at: string;
};
type ActionFilter = "all" | "INSERT" | "UPDATE" | "INVITE" | "ROLE_CHANGE" | "PASSWORD_RESET" | "ACCOUNT_DISABLE" | "ACCOUNT_ENABLE";

const ACTION_LABEL: Record<string, string> = {
  INSERT: "Création",
  UPDATE: "Modification",
  INVITE: "Invitation",
  ROLE_CHANGE: "Changement de rôle",
  PASSWORD_RESET: "Réinitialisation du mot de passe",
  ACCOUNT_DISABLE: "Suspension de compte",
  ACCOUNT_ENABLE: "Réactivation de compte",
  DELETE: "Suppression",
};

function dateLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date indisponible";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export default function PlatformActivityManager() {
  const [events, setEvents] = useState<EventRow[]>([]);
  const [action, setAction] = useState<ActionFilter>("all");
  const [entity, setEntity] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestVersion = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestVersion.current;
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: "1", perPage: "100", safe: "1" });
    if (action !== "all") params.set("action", action);
    if (entity !== "all") params.set("entity", entity);
    try {
      const response = await fetch("/api/admin/audit?" + params.toString(), {
        credentials: "same-origin",
        cache: "no-store",
      });
      const body = await response.json().catch(() => ({})) as { error?: string; events?: EventRow[] };
      if (!response.ok) throw new Error(body.error ?? "journal_indisponible");
      if (requestId === requestVersion.current) setEvents(body.events ?? []);
    } catch {
      if (requestId === requestVersion.current) setError("Le journal d’audit est indisponible. Réessayez.");
    } finally {
      if (requestId === requestVersion.current) setLoading(false);
    }
  }, [action, entity]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => {
      window.clearTimeout(timer);
      requestVersion.current += 1;
    };
  }, [load]);

  const entityOptions = useMemo(() => {
    const values = new Set(events.map((event) => event.entity_table).filter(Boolean));
    return [...values].sort((a, b) => a.localeCompare(b, "fr"));
  }, [events]);

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.eyebrow}>Traçabilité et contrôle</p>
          <h1 className={styles.title}>Activité et sécurité</h1>
          <p className={styles.lead}>Historique des opérations administratives enregistrées par le backend. Les mots de passe et autres secrets ne sont pas affichés.</p>
        </div>
        <button type="button" className={styles.buttonSecondary} onClick={() => void load()} disabled={loading}>
          {loading ? "Actualisation…" : "Actualiser le journal"}
        </button>
      </header>

      <section className={styles.panel}>
        <div className={styles.panelBody}>
          <div className={styles.toolbar}>
            <label className={styles.field}>
              Opération
              <select className={styles.select} value={action} onChange={(event) => setAction(event.target.value as ActionFilter)}>
                <option value="all">Toutes les opérations</option>
                <option value="INSERT">Création</option>
                <option value="UPDATE">Modification</option>
                <option value="INVITE">Invitation</option>
                <option value="ROLE_CHANGE">Changement de rôle</option>
                <option value="PASSWORD_RESET">Réinitialisation mot de passe</option>
                <option value="ACCOUNT_DISABLE">Suspension de compte</option>
                <option value="ACCOUNT_ENABLE">Réactivation de compte</option>
              </select>
            </label>
            <label className={styles.field}>
              Type d’entité
              <select className={styles.select} value={entity} onChange={(event) => setEntity(event.target.value)}>
                <option value="all">Toutes les entités</option>
                {entityOptions.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <span className={styles.muted}>{loading ? "Chargement…" : events.length + " opération(s) affichée(s)"}</span>
          </div>
        </div>
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
        {loading ? <p className={styles.empty} role="status">Chargement du journal…</p> : null}
        {!loading && !error && events.length === 0 ? <p className={styles.empty}>Aucune opération ne correspond à ces filtres.</p> : null}
        {!loading && events.length > 0 ? (
          <div className={styles.activityList}>
            {events.map((event) => (
              <article className={styles.activityRow} key={event.id}>
                <div className={styles.activityDate}>{dateLabel(event.created_at)}</div>
                <div className={styles.activityAction}>{ACTION_LABEL[event.action] ?? event.action}</div>
                <div className={styles.activityEntity}>
                  {event.entity_table}
                  {event.entity_id ? <div className={styles.secondaryText}>Référence : {event.entity_id}</div> : null}
                </div>
                <div className={styles.activityActor}>
                  {event.actor_role ?? "Rôle inconnu"}
                  <div className={styles.secondaryText}>{event.actor_id ? event.actor_id.slice(0, 8) : "Acteur inconnu"}</div>
                </div>
              </article>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}
