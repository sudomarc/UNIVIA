
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./PlatformConsole.module.css";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";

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
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [showFilters, setShowFilters] = useState(false);
  const [error, setError] = useState("");
  const requestVersion = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestVersion.current;
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), perPage: "25", scope: "platform" });
    if (action !== "all") params.set("action", action);
    if (entity !== "all") params.set("entity", entity);
    try {
      const response = await fetch("/api/admin/audit?" + params.toString(), {
        credentials: "same-origin",
        cache: "no-store",
      });
      const body = await response.json().catch(() => ({})) as { error?: string; events?: EventRow[]; total?: number };
      if (!response.ok) throw new Error(body.error ?? "journal_indisponible");
      if (requestId === requestVersion.current) { setEvents(body.events ?? []); setTotal(body.total ?? 0); }
    } catch {
      if (requestId === requestVersion.current) setError("Le journal d’audit est indisponible. Réessayez.");
    } finally {
      if (requestId === requestVersion.current) setLoading(false);
    }
  }, [action, entity, page]);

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
          <h1 className={styles.title}>Activité</h1>
          <p className={styles.lead}>{total.toLocaleString("fr-FR")} opération{total > 1 ? "s" : ""}</p>
        </div>
        <div className={styles.headerActions}>
          <ActionMenu label="Plus d'actions" items={[{ label: "Actualiser", disabled: loading, onSelect: () => void load() }]} />
        </div>
      </header>

      <div className={styles.toolbar}>
        <button type="button" className={styles.buttonSecondary} aria-expanded={showFilters} onClick={() => setShowFilters((value) => !value)}>Filtres</button>
        {showFilters ? (
          <>
            <label className={styles.field}>
              Opération
              <select className={styles.select} value={action} onChange={(event) => { setAction(event.target.value as ActionFilter); setPage(1); }}>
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
              Entité
              <select className={styles.select} value={entity} onChange={(event) => { setEntity(event.target.value); setPage(1); }}>
                <option value="all">Toutes les entités</option>
                {entityOptions.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          </>
        ) : null}
      </div>

      <section className={styles.panel}>
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
        {loading && !events.length ? (
          <div className={styles.skeletonList} aria-hidden="true">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
            ))}
          </div>
        ) : null}
        {!loading && !error && events.length === 0 ? <EmptyState title="Aucune opération" description="Rien ne correspond à ces filtres." /> : null}
        {events.length > 0 ? (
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
      <div className={styles.pagination}>
        <span className={styles.hint}>Page {page} sur {Math.max(1, Math.ceil(total / 25))}</span>
        <div className={styles.actions}>
          <button type="button" className={styles.buttonSecondary} disabled={page <= 1 || loading} onClick={() => setPage((value) => Math.max(1, value - 1))}>Précédent</button>
          <button type="button" className={styles.buttonSecondary} disabled={page * 25 >= total || loading} onClick={() => setPage((value) => value + 1)}>Suivant</button>
        </div>
      </div>
    </div>
  );
}
