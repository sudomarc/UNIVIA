"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { EmptyState } from "@/components/ui/EmptyState";
import { ConfirmModal, Modal } from "@/components/ui/Modal";
import styles from "./CandidatePortal.module.css";

type Program = {
  id: string;
  school: { id: string; name: string; slug: string };
  program: { id: string; name: string; code: string; degree_type: string };
  academic_year: { id: string; label: string };
  application_opens_at: string | null;
  application_closes_at: string | null;
  required_documents: unknown;
  prerequisites: string | null;
};

type Candidate = {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
};

type ApplicationListItem = {
  id: string;
  reference: string;
  status: string;
  submitted_at: string | null;
  decision_reason: string | null;
  converted_at: string | null;
  required_documents: unknown;
  program: { id: string; name: string; code: string } | null;
  academic_year: { id: string; label: string } | null;
};

type ApplicationDocument = {
  id: string;
  document_type: string;
  file_name: string;
  file_size: number;
  mime_type: string;
  uploaded_at: string;
  verified: boolean;
  verification_status: "pending" | "verified" | "rejected";
  rejection_reason: string | null;
};

type ApplicationEvent = {
  id: string;
  event_type: string;
  actor_role: string;
  reason: string | null;
  description: string | null;
  created_at: string;
};

type ApplicationDetail = {
  id: string;
  reference: string;
  status: string;
  form_data: Record<string, unknown> | null;
  decision_reason: string | null;
  submitted_at: string | null;
  converted_at: string | null;
  additional_docs_deadline?: string | null;
  admission_programs: { required_documents: unknown } | null;
  application_documents: ApplicationDocument[];
  application_events: ApplicationEvent[];
};

type Notification = {
  id: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
};

const STATUS_LABEL: Record<string, string> = {
  draft: "Brouillon",
  submitted: "Soumise",
  under_review: "En instruction",
  additional_docs_requested: "Pièces demandées",
  accepted: "Acceptée",
  rejected: "Refusée",
  withdrawn: "Retirée",
  cancelled: "Annulée",
  converted: "Inscrite",
};

function requiredCodes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item === "string") return [item];
    if (item && typeof item === "object") {
      const candidate = item as { code?: unknown; type?: unknown; id?: unknown };
      const code = candidate.code ?? candidate.type ?? candidate.id;
      return typeof code === "string" ? [code] : [];
    }
    return [];
  });
}

function dateLabel(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Africa/Conakry" }).format(date);
}

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (body as { error?: string }).error ?? "erreur";
    const labels: Record<string, string> = {
      session_invalide: "Votre session a expiré. Reconnectez-vous.",
      identifiants_invalides: "E-mail ou mot de passe incorrect.",
      email_non_confirme: "Confirmez votre adresse e-mail avant de vous connecter.",
      compte_inactif_ou_inexistant: "Ce compte candidat n'est pas actif.",
      email_deja_utilise: "Un compte existe déjà pour cette adresse.",
      mot_de_passe_compromis: "Ce mot de passe a déjà fuité publiquement. Choisissez-en un autre.",
      champs_invalides: "Vérifiez les champs du formulaire.",
      programme_introuvable: "Cette formation n'est plus disponible.",
      programme_non_publie: "Cette formation n'accepte pas de candidatures.",
      candidature_deja_en_cours: "Vous avez déjà une candidature active pour cette formation.",
      candidature_deja_existante: "Vous avez déjà une candidature active pour cette formation.",
      limite_atteinte: "Le nombre maximal de candidatures est atteint.",
      pieces_obligatoires_manquantes: "Des pièces obligatoires sont manquantes.",
      soumission_interdite: "Cette candidature ne peut plus être soumise.",
      fichier_non_autorise: "Fichier refusé : format ou taille non autorisé (10 Mo max).",
      document_type_requis: "Indiquez le type de pièce.",
      ajout_document_interdit: "Les pièces ne peuvent plus être ajoutées à ce dossier.",
      document_introuvable: "Cette pièce n'existe plus.",
      trop_de_requetes: "Trop de demandes. Réessayez dans une minute.",
      corps_invalide: "Requête invalide.",
      retrait_interdit: "Ce dossier ne peut plus être retiré.",
      telechargement_indisponible: "Téléchargement indisponible.",
    };
    throw new Error(labels[code] ?? "Une erreur est survenue. Réessayez.");
  }
  return body as T;
}

export default function CandidatePortal() {
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [applications, setApplications] = useState<ApplicationListItem[]>([]);
  const [detail, setDetail] = useState<ApplicationDetail | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [documentType, setDocumentType] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [creatingId, setCreatingId] = useState("");
  const [openingId, setOpeningId] = useState("");
  const [pendingDetail, setPendingDetail] = useState<{ id: string; reference?: string } | null>(null);
  const [showUpload, setShowUpload] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    | { type: "withdraw" }
    | { type: "deleteDocument"; documentId: string; fileName: string }
    | null
  >(null);
  const [query, setQuery] = useState("");
  const [visiblePrograms, setVisiblePrograms] = useState(12);
  const [visibleApplications, setVisibleApplications] = useState(10);
  const [visibleNotifications, setVisibleNotifications] = useState(5);
  const [visibleEvents, setVisibleEvents] = useState(10);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadSession = useCallback(async () => {
    setSessionLoading(true);
    try {
      const result = await readJson<{ authenticated: boolean; candidate?: Candidate }>(
        await fetch("/api/admissions/candidates/auth/session", { credentials: "same-origin", cache: "no-store" })
      );
      setCandidate(result.authenticated && result.candidate ? result.candidate : null);
    } catch {
      setCandidate(null);
    } finally {
      setSessionLoading(false);
    }
  }, []);

  const loadPrograms = useCallback(async () => {
    setLoading(true);
    try {
      const result = await readJson<{ programs: Program[] }>(
        await fetch("/api/admissions/programs", { cache: "no-store" })
      );
      setPrograms(result.programs ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le catalogue des formations est indisponible.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadApplications = useCallback(async () => {
    if (!candidate) {
      setApplications([]);
      return;
    }
    try {
      const [applicationResult, notificationResult] = await Promise.all([
        readJson<{ applications: ApplicationListItem[] }>(
          await fetch("/api/admissions/candidates/me/applications?perPage=20", { credentials: "same-origin", cache: "no-store" })
        ),
        readJson<{ notifications: Notification[] }>(
          await fetch("/api/admissions/candidates/me/notifications?perPage=10", { credentials: "same-origin", cache: "no-store" })
        ).catch(() => ({ notifications: [] })),
      ]);
      setApplications(applicationResult.applications ?? []);
      setNotifications(notificationResult.notifications ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de charger vos candidatures.");
    }
  }, [candidate]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadSession(); void loadPrograms(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadPrograms, loadSession]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadApplications(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadApplications]);

  const unreadCount = useMemo(() => notifications.filter((item) => !item.is_read).length, [notifications]);

  const filteredPrograms = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("fr");
    if (!term) return programs;
    return programs.filter((program) =>
      [program.school.name, program.program.name, program.program.code, program.program.degree_type, program.academic_year.label]
        .some((value) => value.toLocaleLowerCase("fr").includes(term))
    );
  }, [programs, query]);

  async function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (authMode === "register") {
        const result = await readJson<{ email_verification_required: boolean }>(
          await fetch("/api/admissions/candidates/auth/register", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password, full_name: fullName, phone: phone || undefined }),
          })
        );
        setNotice(result.email_verification_required
          ? "Compte créé. Ouvrez le lien reçu par e-mail, puis connectez-vous."
          : "Compte créé. Vous pouvez vous connecter.");
        setAuthMode("login");
      } else {
        await readJson(
          await fetch("/api/admissions/candidates/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password }),
          })
        );
        await loadSession();
        setNotice("Connecté.");
      }
      setPassword("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Authentification impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    try {
      await fetch("/api/admissions/candidates/auth/logout", { method: "POST", credentials: "same-origin" });
    } finally {
      setCandidate(null);
      setApplications([]);
      setNotifications([]);
      setDetail(null);
      setPendingDetail(null);
      setBusy(false);
    }
  }

  async function createApplication(program: Program) {
    if (!candidate) {
      setError("Connectez-vous pour déposer une candidature.");
      return;
    }
    setBusy(true);
    setCreatingId(program.id);
    setError("");
    setNotice("");
    try {
      const result = await readJson<{ application: { id: string; reference: string } }>(
        await fetch("/api/admissions/candidates/me/applications", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            admission_program_id: program.id,
            form_data: {
              program_name: program.program.name,
              academic_year: program.academic_year.label,
              school: program.school.name,
            },
          }),
        })
      );
      setNotice(`Candidature ${result.application.reference} créée.`);
      await Promise.all([
        loadApplications(),
        openApplication(result.application.id, result.application.reference),
      ]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Création de candidature impossible.");
    } finally {
      setCreatingId("");
      setBusy(false);
    }
  }

  async function openApplication(id: string, reference?: string) {
    setError("");
    setOpeningId(id);
    if (detail?.id !== id) {
      setDetail(null);
      setPendingDetail({ id, reference });
      setVisibleEvents(10);
    }
    try {
      const result = await readJson<{ application: ApplicationDetail }>(
        await fetch(`/api/admissions/candidates/me/applications/${encodeURIComponent(id)}`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setDetail(result.application);
      setPendingDetail(null);
      setDocumentType("");
      setFile(null);
      setShowUpload(false);
    } catch (cause) {
      setPendingDetail((current) => current?.id === id ? null : current);
      setError(cause instanceof Error ? cause.message : "Impossible de charger le dossier.");
    } finally {
      setOpeningId((current) => current === id ? "" : current);
    }
  }

  function closeDetail() {
    setDetail(null);
    setPendingDetail(null);
    setShowUpload(false);
    setConfirmAction(null);
  }

  async function uploadDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || !file || !documentType.trim() || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const body = new FormData();
      body.set("application_id", detail.id);
      body.set("document_type", documentType.trim());
      body.set("file", file);
      await readJson(
        await fetch("/api/admissions/candidates/me/documents", {
          method: "POST",
          credentials: "same-origin",
          body,
        })
      );
      setNotice("Pièce ajoutée.");
      setShowUpload(false);
      await openApplication(detail.id, detail.reference);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Ajout de la pièce impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function submitApplication() {
    if (!detail || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await readJson(
        await fetch(`/api/admissions/candidates/me/applications/${encodeURIComponent(detail.id)}`, {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ submit: true }),
        })
      );
      setNotice("Dossier soumis.");
      await Promise.all([openApplication(detail.id, detail.reference), loadApplications()]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Soumission impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function withdrawApplication() {
    if (!detail || busy) return;
    setConfirmAction(null);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await readJson(
        await fetch(`/api/admissions/candidates/me/applications/${encodeURIComponent(detail.id)}`, {
          method: "DELETE",
          credentials: "same-origin",
        })
      );
      setNotice("Candidature retirée.");
      await Promise.all([openApplication(detail.id, detail.reference), loadApplications()]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Retrait impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteDocument(documentId: string) {
    if (busy) return;
    setConfirmAction(null);
    setBusy(true);
    setError("");
    try {
      await readJson(
        await fetch(`/api/admissions/candidates/me/documents/${encodeURIComponent(documentId)}`, {
          method: "DELETE",
          credentials: "same-origin",
        })
      );
      if (detail) await openApplication(detail.id, detail.reference);
      setNotice("Pièce supprimée.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Suppression impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function downloadDocument(documentId: string) {
    try {
      const result = await readJson<{ url: string }>(
        await fetch(`/api/admissions/candidates/me/documents/${encodeURIComponent(documentId)}/download`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      window.open(result.url, "_blank", "noopener,noreferrer");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Téléchargement indisponible.");
    }
  }

  async function markNotificationsRead() {
    if (!unreadCount) return;
    const snapshot = notifications;
    setNotifications((rows) => rows.map((row) => ({ ...row, is_read: true })));
    try {
      await readJson(
        await fetch("/api/admissions/candidates/me/notifications", {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mark_all_as_read: true }),
        })
      );
    } catch {
      setNotifications(snapshot);
      setError("Impossible de marquer les notifications comme lues.");
    }
  }

  const canEdit = detail && (detail.status === "draft" || detail.status === "additional_docs_requested");
  const canUpload = detail && ["draft", "submitted", "additional_docs_requested"].includes(detail.status);
  const canWithdraw = detail && ["draft", "submitted", "under_review", "additional_docs_requested"].includes(detail.status);

  return (
    <main className={styles.page}>
      <header className={styles.hero}>
        <div>
          <h1>Candidature</h1>
          <p className={styles.lead}>
            {candidate
              ? `${applications.length} candidature${applications.length > 1 ? "s" : ""}`
              : `${programs.length} formation${programs.length > 1 ? "s" : ""} ouverte${programs.length > 1 ? "s" : ""}`}
          </p>
        </div>
        {candidate ? (
          <ActionMenu
            label="Compte"
            items={[{ label: "Se déconnecter", disabled: busy, onSelect: () => void logout() }]}
          />
        ) : null}
      </header>

      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      {notice ? <p role="status" className={styles.success}>{notice}</p> : null}

      <section className={styles.panel} id="compte">
        {sessionLoading ? (
          <div className={styles.skeletonList} aria-hidden="true">
            <div className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /></div>
          </div>
        ) : !candidate ? (
          <>
            <div className={styles.panelHeader}>
              <h2>{authMode === "register" ? "Inscription" : "Connexion"}</h2>
            </div>
            <form className={styles.form} onSubmit={authenticate}>
              <div className={styles.tabs} role="tablist" aria-label="Compte candidat">
                <button type="button" role="tab" aria-selected={authMode === "login"} className={authMode === "login" ? styles.tabActive : styles.tab} onClick={() => setAuthMode("login")}>Connexion</button>
                <button type="button" role="tab" aria-selected={authMode === "register"} className={authMode === "register" ? styles.tabActive : styles.tab} onClick={() => setAuthMode("register")}>Inscription</button>
              </div>
              {authMode === "register" ? (
                <>
                  <label className={styles.field}>Nom complet
                    <input className={styles.input} required maxLength={200} autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} />
                  </label>
                  <label className={styles.field}>Téléphone (facultatif)
                    <input className={styles.input} type="tel" maxLength={32} autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} />
                  </label>
                </>
              ) : null}
              <label className={styles.field}>E-mail
                <input className={styles.input} type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
              </label>
              <label className={styles.field}>Mot de passe
                <input className={styles.input} type="password" required minLength={8} maxLength={72} autoComplete={authMode === "register" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} />
              </label>
              <div className={styles.actions}>
                <button type="submit" className={styles.primary} disabled={busy}>
                  {busy ? "Un instant…" : authMode === "register" ? "Créer mon compte" : "Se connecter"}
                </button>
                {authMode === "login" ? <Link className={styles.link} href="/candidature/mot-de-passe">Mot de passe oublié ?</Link> : null}
              </div>
            </form>
          </>
        ) : (
          <>
            <div className={styles.panelHeader}>
              <div>
                <h2>{candidate.full_name}</h2>
                <p className={styles.muted}>{candidate.email}</p>
              </div>
              {unreadCount ? (
                <button type="button" className={styles.secondary} onClick={() => void markNotificationsRead()}>
                  Tout marquer lu
                </button>
              ) : null}
            </div>
            <h3 className={styles.groupTitle}>Notifications{unreadCount ? ` · ${unreadCount} non lue${unreadCount > 1 ? "s" : ""}` : ""}</h3>
            {notifications.length ? (
              <ul className={styles.groupedList}>
                {notifications.slice(0, visibleNotifications).map((notification) => (
                  <li key={notification.id} className={styles.row}>
                    <span className={notification.is_read ? styles.dotRead : styles.dot} aria-hidden="true" />
                    <div className={styles.rowMain}>
                      <strong className={styles.rowTitle}>{notification.title}</strong>
                      <span className={styles.rowMeta}>{notification.message}</span>
                      <span className={styles.rowMeta}>{dateLabel(notification.created_at)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="Aucune notification" />
            )}
            {notifications.length > visibleNotifications ? (
              <div className={styles.pagination}>
                <span className={styles.muted}>{visibleNotifications} sur {notifications.length}</span>
                <button type="button" className={styles.secondary} onClick={() => setVisibleNotifications((value) => value + 5)}>Afficher plus</button>
              </div>
            ) : null}
          </>
        )}
      </section>

      {candidate ? (
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <h2>Mes candidatures</h2>
            <span className={styles.muted}>{applications.length}</span>
          </div>
          {applications.length ? (
            <ul className={styles.groupedList}>
              {applications.slice(0, visibleApplications).map((application) => (
                <li key={application.id} className={styles.row}>
                  <div className={styles.rowMain}>
                    <strong className={styles.rowTitle}>{application.program?.name ?? application.reference}</strong>
                    <span className={styles.rowMeta}>
                      {application.reference}
                      {application.academic_year?.label ? ` · ${application.academic_year.label}` : ""}
                      {application.submitted_at ? ` · Déposée le ${dateLabel(application.submitted_at)}` : ""}
                    </span>
                  </div>
                  <span className={styles.status} data-status={application.status}>
                    {STATUS_LABEL[application.status] ?? application.status}
                  </span>
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={openingId === application.id}
                    onClick={() => void openApplication(application.id, application.reference)}
                  >
                    {openingId === application.id ? "Ouverture…" : "Ouvrir"}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="Aucune candidature" description="Choisissez une formation ci-dessous." />
          )}
          {applications.length > visibleApplications ? (
            <div className={styles.pagination}>
              <span className={styles.muted}>{visibleApplications} sur {applications.length}</span>
              <button type="button" className={styles.secondary} onClick={() => setVisibleApplications((value) => value + 10)}>Afficher plus</button>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <h2>Formations</h2>
          <span className={styles.muted}>{filteredPrograms.length}</span>
        </div>
        <label className={styles.searchBar}>
          <input
            className={styles.input}
            type="search"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setVisiblePrograms(12); }}
            placeholder="Rechercher une formation…"
            aria-label="Rechercher une formation, un établissement ou une année"
          />
        </label>
        {loading && !programs.length ? (
          <div className={styles.skeletonList} aria-hidden="true">
            {[0, 1, 2].map((row) => (
              <div key={row} className={styles.skeletonRow}>
                <span className={styles.skeletonAvatar} />
                <span className={styles.skeletonLine} />
                <span className={styles.skeletonLineShort} />
              </div>
            ))}
          </div>
        ) : filteredPrograms.length ? (
          <div className={styles.grid}>
            {filteredPrograms.slice(0, visiblePrograms).map((program) => (
              <article key={program.id} className={styles.card}>
                <p className={styles.eyebrow}>{program.school.name}</p>
                <h3>{program.program.name}</h3>
                <p className={styles.muted}>{program.program.code} · {program.program.degree_type} · {program.academic_year.label}</p>
                <p className={styles.muted}>
                  {program.application_closes_at ? `Clôture le ${dateLabel(program.application_closes_at)}` : "Candidatures ouvertes"}
                </p>
                <details className={styles.details}>
                  <summary>Prérequis et pièces</summary>
                  {program.prerequisites ? <p>{program.prerequisites}</p> : null}
                  <p>Pièces : {requiredCodes(program.required_documents).join(", ") || "aucune pièce obligatoire"}</p>
                </details>
                {candidate ? (
                  <button
                    type="button"
                    className={styles.primary}
                    disabled={busy}
                    onClick={() => void createApplication(program)}
                  >
                    {creatingId === program.id ? "Création…" : "Candidater"}
                  </button>
                ) : (
                  <Link className={styles.primary} href="#compte">Se connecter</Link>
                )}
              </article>
            ))}
          </div>
        ) : (
          <EmptyState
            title={programs.length ? "Aucun résultat" : "Aucune formation ouverte"}
            description={programs.length ? "Essayez un autre terme." : "Revenez plus tard."}
          />
        )}
        {filteredPrograms.length > visiblePrograms ? (
          <div className={styles.pagination}>
            <span className={styles.muted}>{visiblePrograms} sur {filteredPrograms.length}</span>
            <button type="button" className={styles.secondary} onClick={() => setVisiblePrograms((value) => value + 12)}>Afficher plus</button>
          </div>
        ) : null}
      </section>

      <Modal
        isOpen={Boolean(detail || pendingDetail)}
        onClose={closeDetail}
        title={detail ? `Dossier ${detail.reference}` : pendingDetail?.reference ? `Dossier ${pendingDetail.reference}` : "Dossier"}
        size="lg"
      >
        {!detail ? (
          <div className={styles.skeletonList} aria-hidden="true">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className={styles.skeletonRow}>
                <span className={styles.skeletonAvatar} />
                <span className={styles.skeletonLine} />
                <span className={styles.skeletonLineShort} />
              </div>
            ))}
          </div>
        ) : (
          <div className={styles.detail}>
            <div className={styles.panelHeader}>
              <span className={styles.status} data-status={detail.status}>
                {STATUS_LABEL[detail.status] ?? detail.status}
              </span>
              {canWithdraw ? (
                <ActionMenu
                  label="Plus d'actions"
                  items={[{
                    label: "Retirer la candidature",
                    danger: true,
                    disabled: busy,
                    onSelect: () => setConfirmAction({ type: "withdraw" }),
                  }]}
                />
              ) : null}
            </div>

            {detail.decision_reason ? <p className={styles.decision}>{detail.decision_reason}</p> : null}
            {detail.status === "additional_docs_requested" ? (
              <p className={styles.warning}>
                Pièces complémentaires demandées.{detail.additional_docs_deadline ? ` Délai : ${detail.additional_docs_deadline}.` : ""}
              </p>
            ) : null}

            <div className={styles.panelHeader}>
              <h3 className={styles.groupTitle}>Pièces</h3>
              {canUpload && !showUpload ? (
                <button type="button" className={styles.secondary} onClick={() => setShowUpload(true)}>Ajouter</button>
              ) : null}
            </div>
            {detail.application_documents.length ? (
              <ul className={styles.groupedList}>
                {detail.application_documents.map((document) => (
                  <li key={document.id} className={styles.row}>
                    <div className={styles.rowMain}>
                      <strong className={styles.rowTitle}>{document.file_name}</strong>
                      <span className={styles.rowMeta}>
                        {document.document_type} · {Math.ceil(document.file_size / 1024)} Ko · {dateLabel(document.uploaded_at)}
                      </span>
                      {document.rejection_reason ? <span className={styles.rowMeta}>{document.rejection_reason}</span> : null}
                    </div>
                    <span className={styles.status} data-status={document.verification_status}>
                      {document.verification_status === "verified" ? "Vérifiée" : document.verification_status === "rejected" ? "Rejetée" : "En attente"}
                    </span>
                    <ActionMenu
                      label={`Actions pour ${document.file_name}`}
                      items={[
                        { label: "Télécharger", onSelect: () => void downloadDocument(document.id) },
                        ...(canUpload ? [{
                          label: "Supprimer",
                          danger: true,
                          disabled: busy,
                          onSelect: () => setConfirmAction({ type: "deleteDocument", documentId: document.id, fileName: document.file_name }),
                        }] : []),
                      ]}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                title="Aucune pièce"
                description={canUpload ? "Ajoutez les pièces demandées." : undefined}
                action={canUpload ? <button type="button" className={styles.primary} onClick={() => setShowUpload(true)}>Ajouter une pièce</button> : undefined}
              />
            )}

            {canUpload && showUpload ? (
              <form className={styles.form} onSubmit={uploadDocument}>
                <label className={styles.field}>Type de pièce
                  <input className={styles.input} required maxLength={80} value={documentType} onChange={(event) => setDocumentType(event.target.value)} placeholder="ex. birth_certificate" />
                </label>
                <label className={styles.field}>Fichier
                  <input className={styles.input} type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
                  <span className={styles.muted}>PDF, image ou Word · 10 Mo max</span>
                </label>
                <div className={styles.actions}>
                  <button type="button" className={styles.secondary} onClick={() => setShowUpload(false)}>Annuler</button>
                  <button type="submit" className={styles.primary} disabled={busy || !file || !documentType.trim()}>
                    {busy ? "Ajout…" : "Ajouter"}
                  </button>
                </div>
              </form>
            ) : null}

            <h3 className={styles.groupTitle}>Historique</h3>
            {detail.application_events.length ? (
              <>
                <ul className={styles.timeline}>
                  {detail.application_events.slice(0, visibleEvents).map((event) => (
                    <li key={event.id}>
                      <strong>{event.description ?? event.event_type}</strong>
                      <span>{dateLabel(event.created_at)} · {event.actor_role}</span>
                      {event.reason ? <span>{event.reason}</span> : null}
                    </li>
                  ))}
                </ul>
                {detail.application_events.length > visibleEvents ? (
                  <div className={styles.pagination}>
                    <span className={styles.muted}>{visibleEvents} sur {detail.application_events.length}</span>
                    <button type="button" className={styles.secondary} onClick={() => setVisibleEvents((value) => value + 10)}>Afficher plus</button>
                  </div>
                ) : null}
              </>
            ) : (
              <EmptyState title="Aucun événement" />
            )}

            <div className={styles.actions}>
              <button type="button" className={styles.secondary} onClick={closeDetail}>Fermer</button>
              {canEdit ? (
                <button type="button" className={styles.primary} onClick={() => void submitApplication()} disabled={busy}>
                  {busy ? "Envoi…" : "Soumettre"}
                </button>
              ) : null}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        isOpen={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => {
          if (confirmAction?.type === "withdraw") void withdrawApplication();
          if (confirmAction?.type === "deleteDocument") void deleteDocument(confirmAction.documentId);
        }}
        title={confirmAction?.type === "deleteDocument" ? "Supprimer la pièce ?" : "Retirer la candidature ?"}
        message={confirmAction?.type === "deleteDocument"
          ? `« ${confirmAction.fileName} » sera supprimée du dossier.`
          : "Le dossier ne pourra plus être instruit."}
        confirmLabel={confirmAction?.type === "deleteDocument" ? "Supprimer" : "Retirer"}
        variant="danger"
        confirmLoading={busy}
      />
    </main>
  );
}
