"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import styles from "@/components/dashboard/Management.module.css";

type Ticket = {
  id: string;
  reference: string;
  category: "technique" | "produit" | "securite" | "donnees_personnelles" | "finance";
  priority: "P0" | "P1" | "P2" | "P3";
  status: string;
  subject: string;
  description: string;
  created_at: string;
};

type Incident = {
  id: string;
  reference: string;
  severity: "SEV-1" | "SEV-2" | "SEV-3" | "SEV-4";
  status: string;
  summary: string;
  impact: string | null;
  detected_at: string;
};

type Props = {
  slug: string;
  canManage: boolean;
};

const TICKET_STATUSES = [
  "nouveau",
  "triage",
  "affecte",
  "en_cours",
  "attente_client",
  "resolu",
  "ferme",
  "annule",
] as const;

const INCIDENT_STATUSES = [
  "detecte",
  "confirme",
  "contenu",
  "en_recuperation",
  "resolu",
  "cloture",
] as const;

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error ?? "erreur_support");
  return body as T;
}

export default function SupportWorkspace({ slug, canManage }: Props) {
  const base = `/api/schools/${encodeURIComponent(slug)}/support`;
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [category, setCategory] = useState<Ticket["category"]>("technique");
  const [priority, setPriority] = useState<Ticket["priority"]>("P3");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [incidentSeverity, setIncidentSeverity] = useState<Incident["severity"]>("SEV-4");
  const [incidentSummary, setIncidentSummary] = useState("");
  const [incidentImpact, setIncidentImpact] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const ticketResult = await readJson<{ tickets: Ticket[] }>(
        await fetch(`${base}/tickets`, { credentials: "same-origin", cache: "no-store" })
      );
      setTickets(ticketResult.tickets);
      if (canManage) {
        const incidentResult = await readJson<{ incidents: Incident[] }>(
          await fetch(`${base}/incidents`, { credentials: "same-origin", cache: "no-store" })
        );
        setIncidents(incidentResult.incidents);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "support_indisponible");
    }
  }, [base, canManage]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function createTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await readJson(await fetch(`${base}/tickets`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, priority, subject, description }),
      }));
      setSubject("");
      setDescription("");
      setNotice("Demande de support créée.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ticket_non_cree");
    } finally {
      setBusy(false);
    }
  }

  async function updateTicket(ticketId: string, status: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await readJson(await fetch(`${base}/tickets/${ticketId}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      }));
      setNotice("Statut du ticket enregistré.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ticket_non_modifie");
    } finally {
      setBusy(false);
    }
  }

  async function createIncident(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await readJson(await fetch(`${base}/incidents`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          severity: incidentSeverity,
          summary: incidentSummary,
          impact: incidentImpact || null,
        }),
      }));
      setIncidentSummary("");
      setIncidentImpact("");
      setNotice("Incident enregistré.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "incident_non_cree");
    } finally {
      setBusy(false);
    }
  }

  async function updateIncident(incidentId: string, status: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await readJson(await fetch(`${base}/incidents/${incidentId}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      }));
      setNotice("Étape de l'incident enregistrée.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "incident_non_modifie");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.manager}>
      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      {notice ? <p role="status" className={styles.success}>{notice}</p> : null}

      <div className={styles.financialGrid}>
        <article className={styles.panel}>
          <h2 className={styles.panelTitle}>Créer une demande</h2>
          <p className={styles.hint}>Décrivez votre besoin pour permettre à l&apos;équipe de l&apos;identifier et de le traiter.</p>
          <form onSubmit={createTicket} className={styles.manager} style={{ marginTop: 16 }}>
            <label className={styles.field}>Catégorie
              <select className={styles.select} value={category} onChange={(event) => setCategory(event.target.value as Ticket["category"])}>
                <option value="technique">Technique</option>
                <option value="produit">Produit</option>
                <option value="securite">Sécurité</option>
                <option value="donnees_personnelles">Données personnelles</option>
                <option value="finance">Finance</option>
              </select>
            </label>
            <label className={styles.field}>Priorité
              <select className={styles.select} value={priority} onChange={(event) => setPriority(event.target.value as Ticket["priority"])}>
                <option value="P0">P0 — critique</option>
                <option value="P1">P1 — urgente</option>
                <option value="P2">P2 — normale</option>
                <option value="P3">P3 — faible</option>
              </select>
            </label>
            <label className={styles.field}>Sujet
              <input className={styles.input} required minLength={3} maxLength={160} value={subject} onChange={(event) => setSubject(event.target.value)} />
            </label>
            <label className={styles.field}>Description
              <textarea className={styles.textarea} required minLength={3} maxLength={5000} value={description} onChange={(event) => setDescription(event.target.value)} />
            </label>
            <button type="submit" disabled={busy} className={styles.button}>
              {busy ? "Enregistrement…" : "Créer la demande"}
            </button>
          </form>
        </article>

        {canManage ? (
          <article className={styles.panel}>
            <h2 className={styles.panelTitle}>Déclarer un incident</h2>
            <p className={styles.hint}>Réservez cette déclaration aux incidents qui affectent le service ou les opérations.</p>
            <form onSubmit={createIncident} className={styles.manager} style={{ marginTop: 16 }}>
              <label className={styles.field}>Sévérité
                <select className={styles.select} value={incidentSeverity} onChange={(event) => setIncidentSeverity(event.target.value as Incident["severity"])}>
                  <option value="SEV-1">SEV-1 — critique</option>
                  <option value="SEV-2">SEV-2 — majeure</option>
                  <option value="SEV-3">SEV-3 — significative</option>
                  <option value="SEV-4">SEV-4 — faible</option>
                </select>
              </label>
              <label className={styles.field}>Résumé
                <input className={styles.input} required minLength={3} maxLength={500} value={incidentSummary} onChange={(event) => setIncidentSummary(event.target.value)} />
              </label>
              <label className={styles.field}>Impact observé
                <textarea className={styles.textarea} maxLength={2000} value={incidentImpact} onChange={(event) => setIncidentImpact(event.target.value)} />
              </label>
              <button type="submit" disabled={busy} className={styles.button}>
                {busy ? "Enregistrement…" : "Déclarer l'incident"}
              </button>
            </form>
          </article>
        ) : null}
      </div>

      <article className={styles.panel}>
        <div className={styles.pagination}>
          <div>
            <h2 className={styles.panelTitle}>Demandes de support</h2>
            <p className={styles.hint}>{tickets.length} demande(s) visible(s) pour cet établissement.</p>
          </div>
          <button type="button" className={styles.buttonSecondary} onClick={() => void load()} disabled={busy}>Actualiser</button>
        </div>
        <div className={styles.tableWrap} style={{ marginTop: 14 }}>
          <table className={styles.table}>
            <thead><tr>{["Référence", "Catégorie", "Priorité", "Statut", "Sujet"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
            <tbody>
              {tickets.map((ticket) => (
                <tr key={ticket.id}>
                  <td><strong className={styles.name}>{ticket.reference}</strong></td>
                  <td>{ticket.category}</td>
                  <td><span className={ticket.priority === "P0" || ticket.priority === "P1" ? styles.statusDanger : styles.status}>{ticket.priority}</span></td>
                  <td>
                    {canManage ? (
                      <select className={styles.select} value={ticket.status} disabled={busy} onChange={(event) => void updateTicket(ticket.id, event.target.value)}>
                        {TICKET_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
                      </select>
                    ) : <span className={styles.status}>{ticket.status}</span>}
                  </td>
                  <td>{ticket.subject}</td>
                </tr>
              ))}
              {!tickets.length ? <tr><td colSpan={5} className={styles.empty}>Aucune demande visible pour cet établissement.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </article>

      {canManage ? (
        <article className={styles.panel}>
          <div className={styles.pagination}>
            <div>
              <h2 className={styles.panelTitle}>Incidents</h2>
              <p className={styles.hint}>{incidents.length} incident(s) enregistré(s).</p>
            </div>
          </div>
          <div className={styles.tableWrap} style={{ marginTop: 14 }}>
            <table className={styles.table}>
              <thead><tr>{["Référence", "Sévérité", "Statut", "Résumé"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
              <tbody>
                {incidents.map((incident) => (
                  <tr key={incident.id}>
                    <td><strong className={styles.name}>{incident.reference}</strong></td>
                    <td><span className={incident.severity === "SEV-1" || incident.severity === "SEV-2" ? styles.statusDanger : styles.statusWarning}>{incident.severity}</span></td>
                    <td>
                      <select className={styles.select} value={incident.status} disabled={busy} onChange={(event) => void updateIncident(incident.id, event.target.value)}>
                        {INCIDENT_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
                      </select>
                    </td>
                    <td>{incident.summary}</td>
                  </tr>
                ))}
                {!incidents.length ? <tr><td colSpan={4} className={styles.empty}>Aucun incident enregistré.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </article>
      ) : null}
    </div>
  );
}
