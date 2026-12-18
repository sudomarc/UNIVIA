"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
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
      mot_de_passe_compromis: "Ce mot de passe a déjà été découvert dans une fuite de données publique. Veuillez en choisir un autre, non exposé sur un autre service.",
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
          ? "Compte créé. Une confirmation a été demandée à Supabase Auth : ouvrez le lien reçu si la messagerie est configurée, puis connectez-vous."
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
        setNotice("Connexion réussie.");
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
      setDetail(null);
      setBusy(false);
    }
  }

  async function createApplication(program: Program) {
    if (!candidate) {
      setError("Connectez-vous pour déposer une candidature.");
      return;
    }
    setBusy(true);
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
      setNotice(`Candidature ${result.application.reference} créée. Ajoutez les pièces puis soumettez le dossier.`);
      await loadApplications();
      await openApplication(result.application.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Création de candidature impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function openApplication(id: string) {
    setError("");
    try {
      const result = await readJson<{ application: ApplicationDetail }>(
        await fetch(`/api/admissions/candidates/me/applications/${encodeURIComponent(id)}`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setDetail(result.application);
      setDocumentType("");
      setFile(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de charger le dossier.");
    }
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
      await openApplication(detail.id);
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
      setNotice("Dossier soumis. Vous serez notifié à chaque étape.");
      await openApplication(detail.id);
      await loadApplications();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Soumission impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function withdrawApplication() {
    if (!detail || busy) return;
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
      setNotice("Candidature retirée. L'historique reste conservé.");
      await openApplication(detail.id);
      await loadApplications();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Retrait impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteDocument(documentId: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await readJson(
        await fetch(`/api/admissions/candidates/me/documents/${encodeURIComponent(documentId)}`, {
          method: "DELETE",
          credentials: "same-origin",
        })
      );
      if (detail) await openApplication(detail.id);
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
    try {
      await readJson(
        await fetch("/api/admissions/candidates/me/notifications", {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mark_all_as_read: true }),
        })
      );
      await loadApplications();
    } catch {
      // Non-blocking: the list is refreshed on the next load.
    }
  }

  const canEdit = detail && (detail.status === "draft" || detail.status === "additional_docs_requested");
  const canUpload = detail && ["draft", "submitted", "additional_docs_requested"].includes(detail.status);
  const canWithdraw = detail && ["draft", "submitted", "under_review", "additional_docs_requested"].includes(detail.status);

  return (
    <main className={styles.page}>
      <header className={styles.hero}>
        <p className={styles.eyebrow}>PORTAIL CANDIDAT UNIVIA</p>
        <h1>Catalogue, candidature et suivi de dossier</h1>
        <p className={styles.lead}>
          Consultez les formations ouvertes, déposez vos pièces et suivez chaque étape jusqu&apos;à la décision institutionnelle.
        </p>
      </header>

      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      {notice ? <p role="status" className={styles.success}>{notice}</p> : null}

      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2>Mon compte candidat</h2>
            <p className={styles.muted}>{candidate ? `Connecté : ${candidate.full_name} (${candidate.email})` : "Connectez-vous ou créez un compte pour candidater."}</p>
          </div>
          {candidate ? <button type="button" className={styles.secondary} onClick={() => void logout()} disabled={busy}>Se déconnecter</button> : null}
        </div>

        {sessionLoading ? <p className={styles.muted}>Vérification de la session…</p> : null}

        {!sessionLoading && !candidate ? (
          <form className={styles.form} onSubmit={authenticate}>
            <div className={styles.tabs}>
              <button type="button" className={authMode === "login" ? styles.tabActive : styles.tab} onClick={() => setAuthMode("login")}>Connexion</button>
              <button type="button" className={authMode === "register" ? styles.tabActive : styles.tab} onClick={() => setAuthMode("register")}>Inscription</button>
            </div>
            {authMode === "register" ? (
              <>
                <label className={styles.field}>Nom complet
                  <input className={styles.input} required maxLength={200} value={fullName} onChange={(event) => setFullName(event.target.value)} />
                </label>
                <label className={styles.field}>Téléphone (facultatif)
                  <input className={styles.input} maxLength={32} value={phone} onChange={(event) => setPhone(event.target.value)} />
                </label>
              </>
            ) : null}
            <label className={styles.field}>Adresse e-mail
              <input className={styles.input} type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <label className={styles.field}>Mot de passe
              <input className={styles.input} type="password" required minLength={8} maxLength={72} autoComplete={authMode === "register" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
            <div className={styles.actions}>
              <button type="submit" className={styles.primary} disabled={busy}>{authMode === "register" ? "Créer mon compte" : "Se connecter"}</button>
              <Link className={styles.link} href="/candidature/mot-de-passe">Mot de passe oublié ?</Link>
            </div>
          </form>
        ) : null}

        {candidate ? (
          <div className={styles.account}>
            <div className={styles.panelHeader}>
              <h3>Notifications {unreadCount ? `(${unreadCount} non lue${unreadCount > 1 ? "s" : ""})` : ""}</h3>
              {unreadCount ? <button type="button" className={styles.secondary} onClick={() => void markNotificationsRead()}>Tout marquer comme lu</button> : null}
            </div>
            <ul className={styles.notifications}>
              {notifications.map((notification) => (
                <li key={notification.id} className={notification.is_read ? styles.notificationRead : styles.notification}>
                  <strong>{notification.title}</strong>
                  <span>{notification.message}</span>
                  <small>{dateLabel(notification.created_at)}</small>
                </li>
              ))}
              {!notifications.length ? <li className={styles.muted}>Aucune notification pour le moment.</li> : null}
            </ul>
          </div>
        ) : null}
      </section>

      <section className={styles.panel}>
        <h2>Formations ouvertes aux candidatures</h2>
        {loading ? <p className={styles.muted}>Chargement du catalogue…</p> : null}
        <div className={styles.grid}>
          {programs.map((program) => (
            <article key={program.id} className={styles.card}>
              <p className={styles.eyebrow}>{program.school.name}</p>
              <h3>{program.program.name}</h3>
              <p className={styles.muted}>{program.program.code} · {program.program.degree_type} · {program.academic_year.label}</p>
              {program.prerequisites ? <p><strong>Prérequis :</strong> {program.prerequisites}</p> : null}
              <p className={styles.muted}>
                {program.application_closes_at ? `Clôture : ${dateLabel(program.application_closes_at)}` : "Candidatures ouvertes"}
              </p>
              <p className={styles.muted}>Pièces requises : {requiredCodes(program.required_documents).join(", ") || "aucune pièce obligatoire configurée"}</p>
              <button type="button" className={styles.primary} disabled={busy || !candidate} onClick={() => void createApplication(program)}>
                {candidate ? "Candidater" : "Connectez-vous pour candidater"}
              </button>
            </article>
          ))}
          {!loading && !programs.length ? <p className={styles.muted}>Aucune formation n&apos;est ouverte actuellement.</p> : null}
        </div>
      </section>

      {candidate ? (
        <section className={styles.panel}>
          <h2>Mes candidatures</h2>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th>Référence</th><th>Formation</th><th>Année</th><th>Dépôt</th><th>Statut</th><th></th></tr></thead>
              <tbody>
                {applications.map((application) => (
                  <tr key={application.id}>
                    <td><strong>{application.reference}</strong></td>
                    <td>{application.program?.name ?? "—"}</td>
                    <td>{application.academic_year?.label ?? "—"}</td>
                    <td>{dateLabel(application.submitted_at)}</td>
                    <td>{STATUS_LABEL[application.status] ?? application.status}</td>
                    <td><button type="button" className={styles.secondary} onClick={() => void openApplication(application.id)}>Ouvrir</button></td>
                  </tr>
                ))}
                {!applications.length ? <tr><td colSpan={6} className={styles.muted}>Aucune candidature.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {detail ? (
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2>Dossier {detail.reference}</h2>
              <p className={styles.muted}>Statut : {STATUS_LABEL[detail.status] ?? detail.status}</p>
            </div>
            <button type="button" className={styles.secondary} onClick={() => setDetail(null)}>Fermer</button>
          </div>

          {detail.decision_reason ? <p className={styles.decision}>Motif de la décision : {detail.decision_reason}</p> : null}
          {detail.status === "additional_docs_requested" ? (
            <p className={styles.warning}>Des pièces complémentaires ont été demandées. Ajoutez-les puis soumettez à nouveau le dossier.{detail.additional_docs_deadline ? ` Délai : ${detail.additional_docs_deadline}.` : ""}</p>
          ) : null}

          <h3>Pièces justificatives</h3>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th>Type</th><th>Fichier</th><th>État</th><th>Ajout</th><th></th></tr></thead>
              <tbody>
                {detail.application_documents.map((document) => (
                  <tr key={document.id}>
                    <td>{document.document_type}</td>
                    <td>{document.file_name}<div className={styles.muted}>{Math.ceil(document.file_size / 1024)} Ko</div></td>
                    <td>
                      {document.verification_status === "verified" ? "Vérifiée" : document.verification_status === "rejected" ? "Rejetée" : "En attente"}
                      {document.rejection_reason ? <div className={styles.muted}>{document.rejection_reason}</div> : null}
                    </td>
                    <td>{dateLabel(document.uploaded_at)}</td>
                    <td className={styles.actions}>
                      <button type="button" className={styles.secondary} onClick={() => void downloadDocument(document.id)}>Télécharger</button>
                      {canUpload ? <button type="button" className={styles.danger} onClick={() => void deleteDocument(document.id)} disabled={busy}>Supprimer</button> : null}
                    </td>
                  </tr>
                ))}
                {!detail.application_documents.length ? <tr><td colSpan={5} className={styles.muted}>Aucune pièce déposée.</td></tr> : null}
              </tbody>
            </table>
          </div>

          {canUpload ? (
            <form className={styles.formInline} onSubmit={uploadDocument}>
              <label className={styles.field}>Type de pièce
                <input className={styles.input} required maxLength={80} value={documentType} onChange={(event) => setDocumentType(event.target.value)} placeholder="ex. birth_certificate" />
              </label>
              <label className={styles.field}>Fichier (PDF, JPEG, PNG, WebP, DOC/DOCX — 10 Mo max)
                <input className={styles.input} type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
              </label>
              <button type="submit" className={styles.secondary} disabled={busy || !file || !documentType.trim()}>Ajouter la pièce</button>
            </form>
          ) : null}

          <div className={styles.actions}>
            {canEdit ? <button type="button" className={styles.primary} onClick={() => void submitApplication()} disabled={busy}>Soumettre le dossier</button> : null}
            {canWithdraw ? <button type="button" className={styles.danger} onClick={() => void withdrawApplication()} disabled={busy}>Retirer la candidature</button> : null}
          </div>

          <h3>Historique</h3>
          <ul className={styles.timeline}>
            {detail.application_events.map((event) => (
              <li key={event.id}>
                <strong>{event.description ?? event.event_type}</strong>
                <span>{dateLabel(event.created_at)} · {event.actor_role}</span>
                {event.reason ? <span>{event.reason}</span> : null}
              </li>
            ))}
            {!detail.application_events.length ? <li className={styles.muted}>Aucun événement.</li> : null}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
