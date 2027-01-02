"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type CSSProperties } from "react";
import {
  allowedTransitions,
  isDecisionStatus,
  DECISION_REASON_MIN_LENGTH,
} from "@/lib/admissions";
import { roleCanAccess, type SchoolRole } from "@/lib/school-permissions";
import CataloguePublicationAdmin from "@/components/schools/CataloguePublicationAdmin";
import AdmissionWorkflowAdmin from "@/components/schools/AdmissionWorkflowAdmin";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { CountUp } from "@/components/ui/motion";
import { readListCache, writeListCache } from "@/components/schools/listCache";

const PAGE_SIZE = 25;
import styles from "@/components/schools/SchoolWorkspace.module.css";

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
      motif_transition_requis: "Le workflow actif exige un motif pour cette transition.",
      condition_workflow_non_satisfaite: "Les conditions du workflow actif ne sont pas satisfaites.",
      transition_workflow_indisponible: "Cette transition n'existe pas dans la version du workflow de ce dossier.",
      decision_reservee_direction: "Seule la direction peut prendre la décision d'admission.",
      rejeu_transition_incompatible: "Cette reprise ne correspond pas au motif de l'instruction déjà enregistrée.",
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

export default function AdmissionsWorkspace({
  slug,
  role,
  isDemo = false,
}: {
  slug: string;
  role: SchoolRole;
  isDemo?: boolean;
}) {
  const base = `/api/schools/${encodeURIComponent(slug)}/admissions/applications`;
  const [applications, setApplications] = useState<ApplicationListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  // Disposition 2 : catalogue et workflows derrière le menu …, en
  // feuille — l'écran Admissions reste la file des candidatures.
  const [adminSheet, setAdminSheet] = useState<"catalogue" | "workflows" | null>(null);
  const [query, setQuery] = useState("");
  const [detail, setDetail] = useState<ApplicationDetail | null>(null);
  const [notes, setNotes] = useState("");
  const [decisionReason, setDecisionReason] = useState("");
  const [transitionReason, setTransitionReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const transitions = detail ? allowedTransitions(role, detail.status) : [];
  const decisionTarget = transitions.find((status) => isDecisionStatus(status)) ?? null;
  const decisionReasonMissing = decisionTarget !== null
    && decisionReason.trim().length < DECISION_REASON_MIN_LENGTH;

  const fetchPage = useCallback(async (targetPage: number) => {
    const params = new URLSearchParams({ page: String(targetPage), perPage: String(PAGE_SIZE) });
    if (filter !== "all") params.set("status", filter);
    const result = await readJson<{ applications: ApplicationListItem[]; total: number }>(
      await fetch(`${base}?${params.toString()}`, {
        credentials: "same-origin",
        cache: "no-store",
      })
    );
    writeListCache(`admissions:${base}:${params.toString()}`, result);
    return result;
  }, [base, filter]);

  const loadApplications = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), perPage: String(PAGE_SIZE) });
    if (filter !== "all") params.set("status", filter);
    const cached = readListCache<{ applications: ApplicationListItem[]; total: number }>(`admissions:${base}:${params.toString()}`);
    if (cached) {
      setApplications(cached.applications);
      setTotal(cached.total);
    }
    setLoading(true);
    setError("");
    try {
      const result = await fetchPage(page);
      setApplications(result.applications);
      setTotal(result.total);
      if (page * PAGE_SIZE < result.total) void fetchPage(page + 1).catch(() => undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de charger les candidatures.");
    } finally {
      setLoading(false);
    }
  }, [base, filter, page, fetchPage]);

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
      setTransitionReason("");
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
        body: JSON.stringify(isDecisionStatus(status)
          ? { status, decision_reason: decisionReason.trim() }
          : { status, transition_reason: transitionReason.trim() }),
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

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <section className={styles.manager} aria-label="Gestion des admissions">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Admissions</h2>
          <p className={styles.lead}>{total.toLocaleString("fr-FR")} candidature{total > 1 ? "s" : ""}</p>
        </div>
        <div className={styles.headerActions}>
          <ActionMenu
            label="Plus d'actions"
            items={[
              { label: "Actualiser", disabled: loading, onSelect: () => void loadApplications() },
              { label: "Catalogue public…", onSelect: () => setAdminSheet("catalogue") },
              ...(!isDemo && roleCanAccess(role, "admissions_write")
                ? [{ label: "Workflows d'admission…", onSelect: () => setAdminSheet("workflows") }]
                : []),
            ]}
          />
        </div>
      </div>
      <div className={styles.metrics}>
        <article className={styles.metric}><span className={styles.metricLabel}>À examiner</span><strong className={styles.metricValue}><CountUp value={counts.submitted} /></strong></article>
        <article className={styles.metric}><span className={styles.metricLabel}>En examen</span><strong className={styles.metricValue}><CountUp value={counts.review} /></strong></article>
        <article className={styles.metric}><span className={styles.metricLabel}>Admis</span><strong className={styles.metricValue}><CountUp value={counts.accepted} /></strong></article>
      </div>

      <Modal isOpen={adminSheet === "catalogue"} onClose={() => setAdminSheet(null)} title="Catalogue public" size="lg">
        {adminSheet === "catalogue" ? <CataloguePublicationAdmin slug={slug} role={role} /> : null}
      </Modal>
      <Modal isOpen={adminSheet === "workflows"} onClose={() => setAdminSheet(null)} title="Workflows d'admission" size="lg">
        {adminSheet === "workflows" && !isDemo && roleCanAccess(role, "admissions_write")
          ? <AdmissionWorkflowAdmin slug={slug} />
          : null}
      </Modal>

      <div className={styles.toolbar}>
        <label className={styles.searchBar}>
          <input className={styles.input} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher une référence, un candidat…" aria-label="Rechercher une candidature" />
        </label>
        <button type="button" className={styles.buttonSecondary} aria-expanded={showFilters} onClick={() => setShowFilters((value) => !value)}>Filtres</button>
        {showFilters ? (
          <label className={styles.field}>Statut
            <select className={styles.select} value={filter} onChange={(event) => { setFilter(event.target.value as Filter); setPage(1); }}>
              <option value="all">Tous les statuts</option>
              {(Object.keys(STATUS_LABEL) as Status[]).map((status) => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}
            </select>
          </label>
        ) : null}
      </div>
      <div className={styles.panel}>
        {error ? (
          <div className={styles.noticeRow}>
            <p role="alert" className={styles.error}>{error}</p>
            <button type="button" className={styles.buttonSecondary} disabled={loading} onClick={() => void loadApplications()}>Réessayer</button>
          </div>
        ) : null}
        {notice ? <p role="status" className={styles.success}>{notice}</p> : null}
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr>{["Référence", "Candidat", "Programme", "Année", "Dépôt", "Statut", "Dossier"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
            <tbody>
              {filteredApplications.map((application, index) => (
                <tr key={application.id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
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
            </tbody>
          </table>
        </div>
        {loading && !applications.length ? (
          <div className={styles.skeletonList} aria-hidden="true">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
            ))}
          </div>
        ) : null}
        {!loading && !filteredApplications.length ? (
          <EmptyState title="Aucune candidature" description={query ? "Essayez un autre terme de recherche." : "Les nouvelles candidatures apparaîtront ici."} />
        ) : null}
      </div>
      <div className={styles.pagination}>
        <span className={styles.hint}>Page {page} sur {totalPages}</span>
        <div className={styles.actions}>
          <button type="button" className={styles.buttonSecondary} disabled={page <= 1 || loading} onClick={() => setPage((value) => Math.max(1, value - 1))}>Précédent</button>
          <button type="button" className={styles.buttonSecondary} disabled={page >= totalPages || loading} onClick={() => setPage((value) => Math.min(totalPages, value + 1))}>Suivant</button>
        </div>
      </div>

      <Modal isOpen={detailLoading || detail !== null} onClose={() => setDetail(null)} title={detail ? `Dossier ${detail.reference}` : "Dossier"} size="lg">
      {detailLoading ? (
        <div className={styles.skeletonList} role="status" aria-label="Chargement du dossier">
          {[0, 1, 2].map((row) => (
            <div key={row} className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
          ))}
        </div>
      ) : null}
      {detail ? (
        <div className={styles.manager}>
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
              <h3 className={styles.panelTitle}>Formulaire</h3>
              <div className={styles.formGrid}>
                {Object.entries(detail.form_data).map(([key, value]) => (
                  <div key={key}><span className={styles.muted}>{key.replaceAll("_", " ")}</span><div>{displayValue(value)}</div></div>
                ))}
              </div>
            </section>
          ) : null}

          <section className={styles.manager} style={{ marginTop: 20 }}>
            <h3 className={styles.panelTitle}>Pièces</h3>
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
                <h3 className={styles.panelTitle}>Décision</h3>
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
                  placeholder="Motif communiqué au candidat"
                />
              </label>
            ) : null}
            {decisionTarget && decisionReasonMissing ? (
              <p className={styles.hint}>Le motif de décision est obligatoire pour accepter ou refuser un dossier.</p>
            ) : null}
            {transitions.some((status) => !isDecisionStatus(status)) ? (
              <label className={styles.field}>Motif de transition (si exigé par le workflow actif)
                <textarea
                  className={styles.textarea}
                  maxLength={1000}
                  value={transitionReason}
                  onChange={(event) => setTransitionReason(event.target.value)}
                  placeholder="Motif de l'instruction ou de la transition"
                />
              </label>
            ) : null}
            <form onSubmit={saveNotes} className={styles.manager}>
              <label className={styles.field}>Note administrative
                <textarea className={styles.textarea} maxLength={5000} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Note interne" />
              </label>
              <div className={styles.actions}>
                <button type="submit" className={styles.buttonSecondary} disabled={busy || !notes.trim()}>Enregistrer la note</button>
              </div>
            </form>
          </section>

          <section className={styles.manager} style={{ marginTop: 20 }}>
            <h3 className={styles.panelTitle}>Historique</h3>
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
        </div>
      ) : null}
      </Modal>
    </section>
  );
}
