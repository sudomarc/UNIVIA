"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import styles from "@/components/dashboard/Management.module.css";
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
      <article className={styles.panel} aria-label="Justificatifs de bourse">
        <h2 className={styles.panelTitle}>Justificatifs de bourse</h2>
        <p role="alert" className={styles.error}>
          Accès refusé : les justificatifs de bourse sont réservés à la
          Direction et à la comptabilité.
        </p>
      </article>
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
      setNotice("Justificatif déposé. Il fait partie de l'historique de la décision.");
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
    <article className={styles.panel} aria-label="Justificatifs de bourse">
      <div className={styles.pagination}>
        <div>
          <h2 className={styles.panelTitle}>Justificatifs de bourse</h2>
          <p className={styles.hint}>
            {canUpload
              ? "Déposez les pièces qui fondent votre décision (PDF, JPEG, PNG ou WebP, 10 Mo maximum). Historique non modifiable."
              : "Lecture seule : seul le directeur dépose les pièces ; vous pouvez les consulter pour appliquer la décision."}
          </p>
        </div>
        <button
          type="button"
          className={styles.buttonSecondary}
          onClick={() => void load()}
          disabled={loading}
        >
          Actualiser
        </button>
      </div>

      {notDeployed ? (
        <p role="status" className={styles.hint}>
          Fonctionnalité non déployée : la migration des justificatifs de
          bourse n&apos;est pas encore appliquée sur cet environnement.
        </p>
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
      {loading ? <p className={styles.hint}>Chargement des décisions…</p> : null}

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
            <p className={styles.empty}>
              Aucune décision de bourse pour le moment.
            </p>
          ) : null}

          {selectedId ? (
            <div className={styles.tableWrap} style={{ marginTop: 14 }}>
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
                  {!documents.length ? (
                    <tr>
                      <td colSpan={5} className={styles.empty}>
                        Aucun justificatif déposé pour cette décision.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          ) : null}

          {canUpload && selectedId ? (
            <form onSubmit={upload} className={styles.manager} style={{ marginTop: 16 }}>
              <label className={styles.field}>
                Nouveau justificatif
                <input
                  className={styles.input}
                  type="file"
                  name="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  required
                />
              </label>
              <div className={styles.actions}>
                <button type="submit" className={styles.button} disabled={uploading}>
                  {uploading ? "Dépôt…" : "Déposer le justificatif"}
                </button>
              </div>
            </form>
          ) : null}
        </>
      ) : null}
    </article>
  );
}
