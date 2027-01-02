"use client";

import { useCallback, useEffect, useState, type FormEvent, type CSSProperties } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";
import {
  apiErrorLabel,
  incidentStatusLabel,
  supportCategoryLabel,
  supportStatusLabel,
} from "@/lib/display-labels";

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

const ERROR_LABELS: Record<string, string> = {
  permission_support_requise: "Votre rôle ne permet pas cette action de support.",
  permission_refusee: "Votre rôle ne permet pas cette action de support.",
  champs_invalides: "Vérifiez les champs saisis.",
  categorie_invalide: "Choisissez une catégorie valide.",
  priorite_invalide: "Choisissez une priorité valide.",
  statut_invalide: "Ce changement de statut n'est pas autorisé.",
  transition_invalide: "Ce changement de statut n'est pas autorisé depuis l'état actuel.",
  ticket_introuvable: "Cette demande est introuvable.",
  incident_introuvable: "Cet incident est introuvable.",
  trop_de_requetes: "Trop de demandes. Réessayez dans une minute.",
  session_requise: "Votre session a expiré. Reconnectez-vous.",
};

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      apiErrorLabel((body as { error?: string }).error, ERROR_LABELS, "Le support est indisponible pour le moment. Réessayez.")
    );
  }
  return body as T;
}

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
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
  const [showTicketForm, setShowTicketForm] = useState(false);
  const [showIncidentForm, setShowIncidentForm] = useState(false);
  const [visibleTickets, setVisibleTickets] = useState(25);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const [ticketResult, incidentResult] = await Promise.all([
        readJson<{ tickets: Ticket[] }>(
          await fetch(`${base}/tickets`, { credentials: "same-origin", cache: "no-store" })
        ),
        canManage
          ? readJson<{ incidents: Incident[] }>(
              await fetch(`${base}/incidents`, { credentials: "same-origin", cache: "no-store" })
            )
          : Promise.resolve(null),
      ]);
      setTickets(ticketResult.tickets);
      if (incidentResult) setIncidents(incidentResult.incidents);
    } catch (cause) {
      setError(errorMessage(cause, "Le support est indisponible pour le moment."));
    } finally {
      setLoading(false);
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
      setShowTicketForm(false);
      setNotice("Demande envoyée.");
      await load();
    } catch (cause) {
      setError(errorMessage(cause, "La demande n'a pas pu être envoyée."));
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
      setError(errorMessage(cause, "Le statut n'a pas pu être enregistré."));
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
      setShowIncidentForm(false);
      setNotice("Incident déclaré.");
      await load();
    } catch (cause) {
      setError(errorMessage(cause, "L'incident n'a pas pu être déclaré."));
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
      setError(errorMessage(cause, "L'étape de l'incident n'a pas pu être enregistrée."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.manager}>
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Support</h2>
          <p className={styles.lead}>{tickets.length} demande{tickets.length > 1 ? "s" : ""}</p>
        </div>
        <div className={styles.headerActions}>
          <ActionMenu
            label="Plus d'actions"
            items={[
              { label: "Actualiser", disabled: busy, onSelect: () => void load() },
              ...(canManage ? [{ label: "Déclarer un incident…", onSelect: () => setShowIncidentForm(true) }] : []),
            ]}
          />
          <button type="button" className={styles.button} onClick={() => setShowTicketForm(true)}>+ Nouvelle demande</button>
        </div>
      </div>
      {error && !showTicketForm && !showIncidentForm ? (
        <div className={styles.noticeRow}>
          <p role="alert" className={styles.error}>{error}</p>
          <button type="button" className={styles.buttonSecondary} disabled={loading} onClick={() => void load()}>Réessayer</button>
        </div>
      ) : null}
      {notice ? <p role="status" className={styles.success}>{notice}</p> : null}
      <Modal isOpen={showTicketForm} onClose={() => setShowTicketForm(false)} title="Nouvelle demande" size="md">
          <form onSubmit={createTicket} className={styles.manager}>
            {error ? <p role="alert" className={styles.error}>{error}</p> : null}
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
            <div className={styles.actions}>
              <button type="button" className={styles.buttonSecondary} onClick={() => setShowTicketForm(false)}>Annuler</button>
              <button type="submit" disabled={busy} className={styles.button}>
                {busy ? "Envoi…" : "Envoyer"}
              </button>
            </div>
          </form>
      </Modal>

      {canManage ? (
        <Modal isOpen={showIncidentForm} onClose={() => setShowIncidentForm(false)} title="Déclarer un incident" size="md">
            <form onSubmit={createIncident} className={styles.manager}>
              {error ? <p role="alert" className={styles.error}>{error}</p> : null}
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
              <div className={styles.actions}>
                <button type="button" className={styles.buttonSecondary} onClick={() => setShowIncidentForm(false)}>Annuler</button>
                <button type="submit" disabled={busy} className={styles.button}>
                  {busy ? "Envoi…" : "Déclarer"}
                </button>
              </div>
            </form>
        </Modal>
      ) : null}

      <article className={styles.panel}>
        <div className={styles.panelHeader}><h2 className={styles.panelTitle}>Demandes</h2></div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr>{["Référence", "Catégorie", "Priorité", "Statut", "Sujet"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
            <tbody>
              {tickets.slice(0, visibleTickets).map((ticket, index) => (
                <tr key={ticket.id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                  <td><strong className={styles.name}>{ticket.reference}</strong></td>
                  <td>{supportCategoryLabel(ticket.category)}</td>
                  <td><span className={ticket.priority === "P0" || ticket.priority === "P1" ? styles.statusDanger : styles.status}>{ticket.priority}</span></td>
                  <td>
                    {canManage ? (
                      <select className={styles.select} value={ticket.status} disabled={busy} onChange={(event) => void updateTicket(ticket.id, event.target.value)}>
                        {TICKET_STATUSES.map((status) => <option key={status} value={status}>{supportStatusLabel(status)}</option>)}
                      </select>
                    ) : <span className={styles.status}>{supportStatusLabel(ticket.status)}</span>}
                  </td>
                  <td>{ticket.subject}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {loading && !tickets.length ? (
          <div className={styles.skeletonList} role="status" aria-label="Chargement des demandes">
            {[0, 1, 2].map((row) => (
              <div key={row} className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
            ))}
          </div>
        ) : null}
        {!loading && !tickets.length ? (
          <EmptyState title="Aucune demande" description="Créez la première demande de support." action={<button type="button" className={styles.button} onClick={() => setShowTicketForm(true)}>+ Nouvelle demande</button>} />
        ) : null}
      </article>
      {tickets.length > visibleTickets ? (
        <div className={styles.pagination}>
          <span className={styles.hint}>{visibleTickets} sur {tickets.length}</span>
          <button type="button" className={styles.buttonSecondary} onClick={() => setVisibleTickets((value) => value + 25)}>Afficher plus</button>
        </div>
      ) : null}

      {canManage ? (
        <article className={styles.panel}>
          <div className={styles.panelHeader}><h2 className={styles.panelTitle}>Incidents</h2></div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr>{["Référence", "Sévérité", "Statut", "Résumé"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
              <tbody>
                {incidents.map((incident, index) => (
                  <tr key={incident.id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                    <td><strong className={styles.name}>{incident.reference}</strong></td>
                    <td><span className={incident.severity === "SEV-1" || incident.severity === "SEV-2" ? styles.statusDanger : styles.statusWarning}>{incident.severity}</span></td>
                    <td>
                      <select className={styles.select} value={incident.status} disabled={busy} onChange={(event) => void updateIncident(incident.id, event.target.value)}>
                        {INCIDENT_STATUSES.map((status) => <option key={status} value={status}>{incidentStatusLabel(status)}</option>)}
                      </select>
                    </td>
                    <td>{incident.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!incidents.length ? <EmptyState title="Aucun incident" /> : null}
        </article>
      ) : null}
    </div>
  );
}
