"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  allowedTransitions,
  isDecisionStatus,
  DECISION_REASON_MIN_LENGTH,
  type AdmissionsActorRole,
} from "@/lib/admissions";
import CataloguePublicationAdmin from "@/components/schools/CataloguePublicationAdmin";
import styles from "@/components/dashboard/Management.module.css";

type Status =
  | "draft"
  | "submitted"
  | "under_review"
  | "additional_docs_requested"
  | "accepted"
  | "rejected"
  | "withdrawn"
  | "cancelled"
  | "converted";

type ApplicationListItem = {
  id: string;
  reference: string;
  status: Status;
  submitted_at: string | null;
  reviewed_at: string | null;
  decided_at: string | null;
  candidate: { id: string; email: string; full_name: string; phone: string | null } | null;
  program: { id: string; name: string; code: string } | null;
  academic_year: { id: string; label: string } | null;
};

type ApplicationDetail = {
  id: string;
  reference: string;
  status: Status;
  form_data: Record<string, unknown> | null;
  admin_notes: string | null;
  decision_reason: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  decided_at: string | null;
  candidates: {
    id: string;
    email: string;
    full_name: string;
    phone: string | null;
    date_of_birth: string | null;
    nationality: string | null;
  } | null;
  admission_programs: {
    application_fee_gnf: number;
    programs: { id: string; name: string; code: string; degree_type: string } | null;
    academic_years: { id: string; label: string } | null;
  } | null;
  application_documents: Array<{
    id: string;
    document_type: string;
    file_name: string;
    file_size: number;
    mime_type: string;
    uploaded_at: string;
    verified: boolean;
  }>;
  application_events: Array<{
    id: string;
    event_type: string;
    actor_id: string | null;
    actor_role: string;
    description: string | null;
    created_at: string;
  }>;
};

type Filter = "all" | Status;

const STATUS_LABEL: Record<Status, string> = {
  draft: "Brouillon",
  submitted: "Soumise",
  under_review: "En examen",
  additional_docs_requested: "Pièces demandées",
  accepted: "Admise",
  rejected: "Refusée",
  withdrawn: "Retirée",
  cancelled: "Annulée",
  converted: "Convertie en étudiant",
};


async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (body as { error?: string }).error ?? "erreur";
    const labels: Record<string, string> = {
      session_requise: "Votre session a expiré. Reconnectez-vous.",
      permission_admissions_requise: "Vous n'avez pas accès aux admissions.",
      candidature_introuvable: "Cette candidature n'existe plus.",
      transition_invalide: "Cette transition de statut n'est pas autorisée.",
      motif_decision_requis: "Une décision officielle exige un motif d'au moins 5 caractères.",
      decision_reservee_direction: "Seule la direction peut prendre la décision d'admission.",
      pieces_non_verifiees: "Des pièces requises ne sont pas encore vérifiées.",
      mise_a_jour_impossible: "La mise à jour n'a pas pu être enregistrée.",
      trop_de_requetes: "Trop de demandes. Réessayez dans une minute.",
      erreur_base: "Les données des admissions sont indisponibles.",
    };
    throw new Error(labels[code] ?? "Une erreur est survenue. Réessayez.");
  }
  return body as T;
}

function dateLabel(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Africa/Conakry" }).format(date);
}

function money(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
}

function statusClass(status: Status): string {
  if (status === "accepted") return styles.statusSuccess;
  if (status === "rejected" || status === "withdrawn" || status === "cancelled") return styles.statusDanger;
  if (status === "under_review" || status === "additional_docs_requested") return styles.statusWarning;
  return styles.status;
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return "Valeur structurée";
}

export default function AdmissionsWorkspace({ slug, role }: { slug: string; role: AdmissionsActorRole }) {
  const base = `/api/schools/${encodeURIComponent(slug)}/admissions/applications`;
  const [applications, setApplications] = useState<ApplicationListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [detail, setDetail] = useState<ApplicationDetail | null>(null);
  const [notes, setNotes] = useState("");
  const [decisionReason, setDecisionReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const transitions = detail ? allowedTransitions(role, detail.status) : [];
  const decisionTarget = transitions.find((status) => isDecisionStatus(status)) ?? null;
  const decisionReasonMissing = decisionTarget !== null
    && decisionReason.trim().length < DECISION_REASON_MIN_LENGTH;

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: "1", perPage: "50" });
      if (filter !== "all") params.set("status", filter);
      const result = await readJson<{ applications: ApplicationListItem[]; total: number }>(
        await fetch(`${base}?${params.toString()}`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setApplications(result.applications);
      setTotal(result.total);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de charger les candidatures.");
    } finally {
      setLoading(false);
    }
  }, [base, filter]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadApplications(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadApplications]);

  const filteredApplications = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("fr");
    if (!term) return applications;
    return applications.filter((application) => [
      application.reference,
      application.candidate?.full_name ?? "",
      application.candidate?.email ?? "",
      application.program?.name ?? "",
    ].some((value) => value.toLocaleLowerCase("fr").includes(term)));
  }, [applications, query]);

  async function openApplication(id: string) {
    setDetailLoading(true);
    setDetail(null);
    setError("");
    setNotice("");
    try {
      const result = await readJson<{ application: ApplicationDetail }>(
        await fetch(`${base}/${encodeURIComponent(id)}`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setDetail(result.application);
      setNotes(result.application.admin_notes ?? "");
      setDecisionReason(result.application.decision_reason ?? "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de charger le dossier.");
    } finally {
      setDetailLoading(false);
    }
  }

  async function updateStatus(status: Status) {
    if (!detail || busy) return;
    // An official decision is never implicit: the motive is mandatory and is a
    // candidate-facing field, never the internal staff note.
    if (isDecisionStatus(status) && decisionReason.trim().length < DECISION_REASON_MIN_LENGTH) {
      setError("Une décision officielle exige un motif d'au moins 5 caractères.");
      setNotice("");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await readJson(await fetch(`${base}/${encodeURIComponent(detail.id)}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isDecisionStatus(status) ? { status, decision_reason: decisionReason.trim() } : { status }),
      }));
      setNotice("Statut de candidature mis à jour.");
      await openApplication(detail.id);
      await loadApplications();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La décision n'a pas pu être enregistrée.");
    } finally {
      setBusy(false);
    }
  }

  async function saveNotes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || !notes.trim() || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await readJson(await fetch(`${base}/${encodeURIComponent(detail.id)}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ admin_notes: notes.trim() }),
      }));
      setNotice("Note administrative enregistrée.");
      await openApplication(detail.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La note n'a pas pu être enregistrée.");
    } finally {
      setBusy(false);
    }
  }

  const counts = useMemo(() => ({
    visible: applications.length,
    submitted: applications.filter((item) => item.status === "submitted").length,
    review: applications.filter((item) => item.status === "under_review").length,
    accepted: applications.filter((item) => item.status === "accepted").length,
  }), [applications]);

  return (
    <section className={styles.manager} aria-label="Gestion des admissions">
      <div className={styles.formGrid}>
        <article className={styles.panel}>
          <span className={styles.muted}>Dossiers chargés</span>
          <strong className={styles.metricValue}>{counts.visible}</strong>
          <span className={styles.hint}>Sur {total} candidature(s) pour ce filtre</span>
        </article>
        <article className={styles.panel}>
          <span className={styles.muted}>À examiner</span>
          <strong className={styles.metricValue}>{counts.submitted}</strong>
          <span className={styles.hint}>Candidatures soumises</span>
        </article>
        <article className={styles.panel}>
          <span className={styles.muted}>En examen</span>
          <strong className={styles.metricValue}>{counts.review}</strong>
          <span className={styles.hint}>Instruction en cours</span>
        </article>
        <article className={styles.panel}>
          <span className={styles.muted}>Admis</span>
          <strong className={styles.metricValue}>{counts.accepted}</strong>
          <span className={styles.hint}>Décisions positives</span>
        </article>
      </div>

      <CataloguePublicationAdmin slug={slug} role={role} />

      <div className={styles.panel}>
        <div className={styles.pagination}>
          <div>
            <h2 className={styles.panelTitle}>Candidatures</h2>
            <p className={styles.hint}>Consultez les dossiers et suivez leur instruction administrative.</p>
          </div>
          <button type="button" className={styles.buttonSecondary} onClick={() => void loadApplications()} disabled={loading}>Actualiser</button>
        </div>
        <div className={styles.toolbar} style={{ marginTop: 14 }}>
          <label className={styles.field}>Rechercher
            <input className={styles.input} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Référence, candidat ou programme" />
          </label>
          <label className={styles.field}>Statut
            <select className={styles.select} value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
              <option value="all">Tous les statuts</option>
              {(Object.keys(STATUS_LABEL) as Status[]).map((status) => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}
            </select>
          </label>
          <span className={styles.muted}>{filteredApplications.length} résultat(s)</span>
        </div>
        {error ? <p role="alert" className={styles.error}>{error}</p> : null}
        {notice ? <p role="status" className={styles.success}>{notice}</p> : null}
        <div className={styles.tableWrap} style={{ marginTop: 14 }}>
          <table className={styles.table}>
            <thead><tr>{["Référence", "Candidat", "Programme", "Année", "Dépôt", "Statut", "Dossier"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
            <tbody>
              {filteredApplications.map((application) => (
                <tr key={application.id}>
                  <td><strong className={styles.name}>{application.reference}</strong></td>
                  <td>
                    <strong>{application.candidate?.full_name ?? "Candidat inconnu"}</strong>
                    <div className={styles.muted}>{application.candidate?.email ?? "—"}</div>
                  </td>
                  <td>{application.program?.name ?? "—"}</td>
                  <td>{application.academic_year?.label ?? "—"}</td>
                  <td>{dateLabel(application.submitted_at)}</td>
                  <td><span className={statusClass(application.status)}>{STATUS_LABEL[application.status] ?? application.status}</span></td>
                  <td><button type="button" className={styles.buttonSecondary} onClick={() => void openApplication(application.id)}>Consulter</button></td>
                </tr>
              ))}
              {!loading && !filteredApplications.length ? <tr><td colSpan={7} className={styles.empty}>Aucune candidature ne correspond à cette sélection.</td></tr> : null}
            </tbody>
          </table>
        </div>
        {loading ? <p className={styles.hint}>Chargement des candidatures…</p> : null}
        <p className={styles.hint} style={{ marginTop: 12 }}>La liste affiche jusqu&apos;à 50 dossiers par requête. Le tri, la recherche et la pagination complète pourront être étendus dans une étape dédiée.</p>
      </div>

      {detailLoading ? <div className={styles.panel}><p className={styles.empty}>Chargement du dossier…</p></div> : null}

      {detail ? (
        <article className={styles.panel}>
          <div className={styles.pagination}>
            <div>
              <h2 className={styles.panelTitle}>Dossier {detail.reference}</h2>
              <p className={styles.hint}>Candidat, programme, pièces justificatives et historique des décisions.</p>
            </div>
            <button type="button" className={styles.buttonSecondary} onClick={() => setDetail(null)}>Fermer</button>
          </div>
          <div className={styles.formGrid} style={{ marginTop: 16 }}>
            <div><span className={styles.muted}>Candidat</span><div className={styles.name}>{detail.candidates?.full_name ?? "—"}</div></div>
            <div><span className={styles.muted}>E-mail</span><div>{detail.candidates?.email ?? "—"}</div></div>
            <div><span className={styles.muted}>Téléphone</span><div>{detail.candidates?.phone ?? "—"}</div></div>
            <div><span className={styles.muted}>Nationalité</span><div>{detail.candidates?.nationality ?? "—"}</div></div>
            <div><span className={styles.muted}>Programme</span><div>{detail.admission_programs?.programs?.name ?? "—"}</div></div>
            <div><span className={styles.muted}>Année académique</span><div>{detail.admission_programs?.academic_years?.label ?? "—"}</div></div>
            <div><span className={styles.muted}>Frais de candidature</span><div>{detail.admission_programs ? money(detail.admission_programs.application_fee_gnf) : "—"}</div></div>
          </div>

          {detail.form_data && Object.keys(detail.form_data).length ? (
            <section className={styles.manager} style={{ marginTop: 20 }}>
              <h3 className={styles.panelTitle}>Informations du formulaire</h3>
              <div className={styles.formGrid}>
                {Object.entries(detail.form_data).map(([key, value]) => (
                  <div key={key}><span className={styles.muted}>{key.replaceAll("_", " ")}</span><div>{displayValue(value)}</div></div>
                ))}
              </div>
            </section>
          ) : null}

          <section className={styles.manager} style={{ marginTop: 20 }}>
            <h3 className={styles.panelTitle}>Pièces justificatives</h3>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>Type</th><th>Fichier</th><th>Ajouté le</th><th>Vérification</th></tr></thead>
                <tbody>
                  {detail.application_documents?.map((document) => (
                    <tr key={document.id}>
                      <td>{document.document_type}</td>
                      <td><strong>{document.file_name}</strong><div className={styles.muted}>{document.mime_type} · {Math.ceil(document.file_size / 1024)} Ko</div></td>
                      <td>{dateLabel(document.uploaded_at)}</td>
                      <td><span className={document.verified ? styles.statusSuccess : styles.statusWarning}>{document.verified ? "Vérifié" : "À vérifier"}</span></td>
                    </tr>
                  ))}
                  {!detail.application_documents?.length ? <tr><td colSpan={4} className={styles.empty}>Aucune pièce justificative.</td></tr> : null}
                </tbody>
              </table>
            </div>
          </section>

          <section className={styles.manager} style={{ marginTop: 20 }}>
            <div className={styles.pagination}>
              <div>
                <h3 className={styles.panelTitle}>Décision et instruction</h3>
                <p className={styles.hint}>Seules les transitions autorisées par le dossier peuvent être appliquées.</p>
              </div>
              <span className={statusClass(detail.status)}>{STATUS_LABEL[detail.status]}</span>
            </div>
            <div className={styles.actions}>
              {transitions.map((status) => (
                <button
                  key={status}
                  type="button"
                  className={status === "accepted" ? styles.button : styles.buttonSecondary}
                  onClick={() => void updateStatus(status)}
                  disabled={busy || (isDecisionStatus(status) && decisionReasonMissing)}
                >
                  {STATUS_LABEL[status]}
                </button>
              ))}
              {!transitions.length ? <span className={styles.hint}>Aucune transition disponible pour ce statut.</span> : null}
            </div>
            {decisionTarget ? (
              <label className={styles.field}>Motif de la décision (communiqué au candidat)
                <textarea
                  className={styles.textarea}
                  maxLength={1000}
                  value={decisionReason}
                  onChange={(event) => setDecisionReason(event.target.value)}
                  placeholder="Motif officiel de la décision d'admission..."
                />
              </label>
            ) : null}
            {decisionTarget && decisionReasonMissing ? (
              <p className={styles.hint}>Le motif de décision est obligatoire pour accepter ou refuser un dossier.</p>
            ) : null}
            <form onSubmit={saveNotes} className={styles.manager}>
              <label className={styles.field}>Note administrative
                <textarea className={styles.textarea} maxLength={5000} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Consigner une note interne..." />
              </label>
              <div className={styles.actions}>
                <button type="submit" className={styles.buttonSecondary} disabled={busy || !notes.trim()}>Enregistrer la note</button>
              </div>
            </form>
          </section>

          <section className={styles.manager} style={{ marginTop: 20 }}>
            <h3 className={styles.panelTitle}>Historique du dossier</h3>
            <div className={styles.notificationList}>
              {detail.application_events?.map((event) => (
                <div className={styles.notificationItem} key={event.id}>
                  <div className={styles.notificationContent}>
                    <strong>{event.description ?? event.event_type}</strong>
                    <div className={styles.notificationMeta}>
                      <span>{dateLabel(event.created_at)}</span>
                      <span>{event.actor_role}</span>
                    </div>
                  </div>
                </div>
              ))}
              {!detail.application_events?.length ? <p className={styles.empty}>Aucun événement enregistré.</p> : null}
            </div>
          </section>
        </article>
      ) : null}
    </section>
  );
}
