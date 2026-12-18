"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";
import {
  canReadScholarshipDocuments,
  canUploadScholarshipDocument,
  scholarshipDocumentErrorLabel,
} from "@/lib/scholarship";

/**
 * Justificatifs des décisions de bourse (#314).
 *
 * Le directeur dépose les pièces ; la comptabilité les consulte et les
 * télécharge via URL signée courte. Historique append-only : aucune
 * pièce enregistrée ne peut être modifiée ou supprimée depuis l'écran.
 */

type Scholarship = {
  id: string;
  kind: string;
  status: string;
  reason: string;
  created_at: string;
};

type ScholarshipDocument = {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
};

const KIND_LABEL: Record<string, string> = {
  bourse: "Bourse",
  reduction: "Réduction",
  exoneration: "Exonération",
};

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    const error = new Error(
      scholarshipDocumentErrorLabel(body.error ?? "erreur")
    ) as Error & { code?: string; status?: number };
    error.code = body.error;
    error.status = response.status;
    throw error;
  }
  return body as T;
}

export default function ScholarshipDocuments({
  slug,
  role,
}: {
  slug: string;
  role: string;
}) {
  const base = `/api/schools/${encodeURIComponent(slug)}/accounting/scholarships`;
  const [scholarships, setScholarships] = useState<Scholarship[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [documents, setDocuments] = useState<ScholarshipDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [notDeployed, setNotDeployed] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const canUpload = canUploadScholarshipDocument(role);

  const noteFailure = useCallback((cause: unknown, fallback: string) => {
    const code = (cause as { code?: string }).code;
    const status = (cause as { status?: number }).status;
    if (code === "fonctionnalite_non_deployee" || status === 503) {
      setNotDeployed(true);
    }
    if (status === 403) setPermissionDenied(true);
    setError(cause instanceof Error ? cause.message : fallback);
  }, []);

  const loadDocuments = useCallback(
    async (scholarshipId: string) => {
      if (!scholarshipId) {
        setDocuments([]);
        return;
      }
      const result = await readJson<{ documents: ScholarshipDocument[] }>(
        await fetch(`${base}/${encodeURIComponent(scholarshipId)}/documents`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setDocuments(result.documents);
    },
    [base]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await readJson<{ scholarships: Scholarship[] }>(
        await fetch(base, { credentials: "same-origin", cache: "no-store" })
      );
      setScholarships(result.scholarships);
      const first = result.scholarships[0]?.id ?? "";
      setSelectedId((current) => current || first);
      await loadDocuments(first);
      setNotDeployed(false);
      setPermissionDenied(false);
    } catch (cause) {
      noteFailure(cause, "Décisions de bourse indisponibles.");
    } finally {
      setLoading(false);
    }
  }, [base, loadDocuments, noteFailure]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  if (!canReadScholarshipDocuments(role)) {
    return (
      <section className={styles.manager} aria-label="Justificatifs de bourse">
        <div className={styles.panel}>
          <EmptyState title="Accès refusé" description="Réservé à la Direction et à la comptabilité." />
        </div>
      </section>
    );
  }

  async function selectScholarship(scholarshipId: string) {
    setSelectedId(scholarshipId);
    setError("");
    setNotice("");
    try {
      await loadDocuments(scholarshipId);
    } catch (cause) {
      noteFailure(cause, "Justificatifs indisponibles.");
    }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploading || !selectedId || !canUpload) return;
    const form = event.currentTarget;
    const input = form.elements.namedItem("file") as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) {
      setError(scholarshipDocumentErrorLabel("justificatif_requis"));
      return;
    }
    setUploading(true);
    setError("");
    setNotice("");
    try {
      const body = new FormData();
      body.set("file", file);
      await readJson(
        await fetch(`${base}/${encodeURIComponent(selectedId)}/documents`, {
          method: "POST",
          credentials: "same-origin",
          body,
        })
      );
      setNotice("Justificatif déposé.");
      setShowUpload(false);
      form.reset();
      await loadDocuments(selectedId);
    } catch (cause) {
      noteFailure(cause, "Dépôt du justificatif impossible.");
    } finally {
      setUploading(false);
    }
  }

  async function download(document: ScholarshipDocument) {
    if (!selectedId) return;
    setError("");
    try {
      const result = await readJson<{ url: string }>(
        await fetch(
          `${base}/${encodeURIComponent(selectedId)}/documents/${encodeURIComponent(document.id)}/download`,
          { credentials: "same-origin", cache: "no-store" }
        )
      );
      window.open(result.url, "_blank", "noopener,noreferrer");
    } catch (cause) {
      noteFailure(cause, "Téléchargement indisponible.");
    }
  }

  return (
      <section className={styles.manager} aria-label="Justificatifs de bourse">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Bourses</h2>
          <p className={styles.lead}>{scholarships.length} décision{scholarships.length > 1 ? "s" : ""}</p>
        </div>
        <div className={styles.headerActions}>
          <ActionMenu label="Plus d'actions" items={[{ label: "Actualiser", disabled: loading, onSelect: () => void load() }]} />
          {canUpload && selectedId ? (
            <button type="button" className={styles.button} onClick={() => setShowUpload(true)}>Déposer le justificatif</button>
          ) : null}
        </div>
      </div>
      {notDeployed ? (
        <div className={styles.panel}><EmptyState title="Fonctionnalité non déployée" description="Les justificatifs de bourse ne sont pas encore activés." /></div>
      ) : null}
      {permissionDenied ? (
        <p role="alert" className={styles.error}>
          Accès refusé : votre rôle ne permet pas cette action sur les
          justificatifs.
        </p>
      ) : null}
      {error && !notDeployed && !permissionDenied ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className={styles.success}>
          {notice}
        </p>
      ) : null}
      {loading ? <div className={styles.panel}><div className={styles.skeletonList} aria-hidden="true"><div className={styles.skeletonRow}><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div></div></div> : null}

      {!loading && !notDeployed ? (
        <>
          <div className={styles.formGrid} style={{ marginTop: 14 }}>
            <label className={styles.field}>
              Décision de la Direction
              <select
                className={styles.select}
                value={selectedId}
                onChange={(event) => void selectScholarship(event.target.value)}
              >
                <option value="">Choisir une décision</option>
                {scholarships.map((scholarship) => (
                  <option key={scholarship.id} value={scholarship.id}>
                    {KIND_LABEL[scholarship.kind] ?? scholarship.kind} ·{" "}
                    {scholarship.status} · {scholarship.reason}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {!scholarships.length ? (
            <div className={styles.panel}><EmptyState title="Aucune décision" description="Les décisions de bourse apparaîtront ici." /></div>
          ) : null}

          {selectedId ? (
            <div className={styles.panel}><div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Pièce</th>
                    <th>Format</th>
                    <th>Taille</th>
                    <th>Déposée le</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {documents.map((document) => (
                    <tr key={document.id}>
                      <td>
                        <strong>{document.file_name}</strong>
                      </td>
                      <td>{document.mime_type}</td>
                      <td>{Math.ceil(document.size_bytes / 1024)} Ko</td>
                      <td>
                        {new Intl.DateTimeFormat("fr-FR", {
                          dateStyle: "medium",
                          timeZone: "Africa/Conakry",
                        }).format(new Date(document.created_at))}
                      </td>
                      <td>
                        <button
                          type="button"
                          className={styles.buttonSecondary}
                          onClick={() => void download(document)}
                        >
                          Télécharger
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!documents.length ? (
              <EmptyState title="Aucun justificatif déposé" description={canUpload ? "Dépose le premier justificatif." : undefined} action={canUpload ? <button type="button" className={styles.button} onClick={() => setShowUpload(true)}>Déposer le justificatif</button> : undefined} />
            ) : null}
            </div>
          ) : null}

          {canUpload && selectedId ? (
            <Modal isOpen={showUpload} onClose={() => setShowUpload(false)} title="Déposer le justificatif" size="sm">
            <form onSubmit={upload} className={styles.manager}>
              <p className={styles.hint}>PDF, JPEG, PNG ou WebP · 10 Mo maximum</p>
              <label className={styles.field}>
                Fichier
                <input
                  className={styles.input}
                  type="file"
                  name="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  required
                />
              </label>
              <div className={styles.actions}>
                <button type="button" className={styles.buttonSecondary} onClick={() => setShowUpload(false)}>Annuler</button>
                <button type="submit" className={styles.button} disabled={uploading}>
                  {uploading ? "Dépôt…" : "Déposer"}
                </button>
              </div>
            </form>
            </Modal>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
