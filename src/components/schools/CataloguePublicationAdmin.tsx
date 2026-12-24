"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";
import {
  canAdministerCatalogue,
  catalogueAdminErrorLabel,
  type CataloguePublicationAction,
  type CatalogueState,
} from "@/lib/public-catalogue";

/**
 * Écran d'administration de la publication du catalogue (#174).
 *
 * Liste toutes les entrées du tenant (non publiées, ouvertes, clôturées,
 * archivées — état calculé côté serveur), crée une entrée non publiée et
 * publie/dépublie/archive via l'API tenant, qui revérifie rôle et tenant.
 * Les candidats ne voient que la projection publique liste blanche des
 * programmes ouverts ; la capacité interne ne sort jamais publiquement.
 */

type CatalogueEntry = {
  id: string;
  etat: CatalogueState;
  is_published: boolean;
  publication_version: number;
  published_at: string | null;
  application_opens_at: string | null;
  application_closes_at: string | null;
  max_applications: number | null;
  application_fee_gnf: number;
  required_documents: string[];
  program: { id: string; name: string; code: string } | null;
  academic_year: { id: string; label: string } | null;
};

type ProgramOption = { id: string; name: string; code: string };
type YearOption = { id: string; label: string; is_current?: boolean };

const STATE_LABEL: Record<CatalogueState, string> = {
  non_publie: "Non publié",
  ouvert: "Ouvert aux candidatures",
  cloture: "Clôturé",
  archive: "Archivé",
};

function stateClass(etat: CatalogueState): string {
  if (etat === "ouvert") return styles.statusSuccess;
  if (etat === "cloture" || etat === "archive") return styles.statusDanger;
  return styles.statusWarning;
}

function dateLabel(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeZone: "Africa/Conakry",
  }).format(date);
}

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    const error = new Error(catalogueAdminErrorLabel(body.error ?? "erreur")) as Error & {
      code?: string;
      status?: number;
    };
    error.code = body.error;
    error.status = response.status;
    throw error;
  }
  return body as T;
}

export default function CataloguePublicationAdmin({
  slug,
  role,
}: {
  slug: string;
  role: string;
}) {
  const base = `/api/schools/${encodeURIComponent(slug)}/admissions/programs`;
  const [entries, setEntries] = useState<CatalogueEntry[]>([]);
  const [programOptions, setProgramOptions] = useState<ProgramOption[]>([]);
  const [yearOptions, setYearOptions] = useState<YearOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [notDeployed, setNotDeployed] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);

  const [programId, setProgramId] = useState("");
  const [yearId, setYearId] = useState("");
  const [opensAt, setOpensAt] = useState("");
  const [closesAt, setClosesAt] = useState("");
  const [fee, setFee] = useState("0");
  const [maxApplications, setMaxApplications] = useState("");
  const [documents, setDocuments] = useState("");
  const [prerequisites, setPrerequisites] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await readJson<{
        catalogue: CatalogueEntry[];
        program_options: ProgramOption[];
        academic_year_options: YearOption[];
      }>(await fetch(base, { credentials: "same-origin", cache: "no-store" }));
      setEntries(result.catalogue);
      setProgramOptions(result.program_options);
      setYearOptions(result.academic_year_options);
      setNotDeployed(false);
      setPermissionDenied(false);
    } catch (cause) {
      const code = (cause as { code?: string }).code;
      const status = (cause as { status?: number }).status;
      if (code === "fonctionnalite_non_deployee" || status === 503) setNotDeployed(true);
      if (status === 403) setPermissionDenied(true);
      setError(cause instanceof Error ? cause.message : "Catalogue indisponible.");
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  if (!canAdministerCatalogue(role)) {
    return (
      <article className={styles.panel} aria-label="Publication du catalogue">
        <h2 className={styles.panelTitle}>Catalogue public des formations</h2>
        <p role="alert" className={styles.error}>
          Accès refusé : la publication du catalogue est réservée à la Direction,
          à l&apos;administration et au service Admissions.
        </p>
      </article>
    );
  }

  async function createEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating || !programId || !yearId) return;
    setCreating(true);
    setError("");
    setNotice("");
    try {
      await readJson(
        await fetch(base, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            program_id: programId,
            academic_year_id: yearId,
            application_opens_at: opensAt ? new Date(opensAt).toISOString() : null,
            application_closes_at: closesAt ? new Date(closesAt).toISOString() : null,
            application_fee_gnf: Number(fee),
            max_applications: maxApplications ? Number(maxApplications) : null,
            required_documents: documents
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean),
            prerequisites: prerequisites.trim() || null,
            contact_email: contactEmail.trim() || null,
            contact_phone: contactPhone.trim() || null,
          }),
        })
      );
      setShowForm(false);
      setNotice("Entrée créée, non publiée.");
      await load();
    } catch (cause) {
      const code = (cause as { code?: string }).code;
      if (code === "fonctionnalite_non_deployee") setNotDeployed(true);
      setError(cause instanceof Error ? cause.message : "Création impossible.");
    } finally {
      setCreating(false);
    }
  }

  async function act(entry: CatalogueEntry, action: CataloguePublicationAction) {
    if (busyId) return;
    setBusyId(entry.id);
    setError("");
    setNotice("");
    try {
      const result = await readJson<{
        catalogue_entry: { publication_version: number; etat: CatalogueState };
        unchanged: boolean;
      }>(
        await fetch(`${base}/${encodeURIComponent(entry.id)}`, {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        })
      );
      setNotice(
        result.unchanged
          ? "Aucun changement : cet état était déjà atteint."
          : action === "publish"
            ? `Programme publié (version ${result.catalogue_entry.publication_version}). Les candidats voient cette version si la période est ouverte.`
            : action === "unpublish"
              ? "Programme dépublié : il n'apparaît plus dans le catalogue public."
              : "Programme archivé : il ne réapparaîtra pas dans le catalogue public."
      );
      await load();
    } catch (cause) {
      const code = (cause as { code?: string }).code;
      const status = (cause as { status?: number }).status;
      if (code === "fonctionnalite_non_deployee" || status === 503) setNotDeployed(true);
      if (status === 403) setPermissionDenied(true);
      setError(cause instanceof Error ? cause.message : "Action impossible.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <article className={styles.panel} aria-label="Publication du catalogue">
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>Catalogue public</h2>
          <p className={styles.panelHint}>{entries.filter((entry) => entry.is_published).length} formation{entries.filter((entry) => entry.is_published).length > 1 ? "s" : ""} publiée{entries.filter((entry) => entry.is_published).length > 1 ? "s" : ""}</p>
        </div>
        <div className={styles.headerActions}>
          <ActionMenu label="Plus d'actions" items={[{ label: "Actualiser", disabled: loading, onSelect: () => void load() }]} />
          <button type="button" className={styles.button} onClick={() => setShowForm(true)}>Nouvelle entrée</button>
        </div>
      </div>

      {notDeployed ? (
        <EmptyState title="Fonctionnalité non déployée" description="Le catalogue public n'est pas encore activé." />
      ) : null}
      {permissionDenied ? (
        <p role="alert" className={styles.error}>
          Accès refusé : votre rôle ne permet pas de publier le catalogue.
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
      {loading ? <div className={styles.skeletonList} role="status" aria-label="Chargement du catalogue"><div className={styles.skeletonRow}><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div></div> : null}

      {!loading && !notDeployed ? (
        <>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Formation</th>
                  <th>Année</th>
                  <th>État (serveur)</th>
                  <th>Version publiée</th>
                  <th>Période</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      <strong>{entry.program?.name ?? "Formation"}</strong>
                      <div className={styles.muted}>{entry.program?.code ?? ""}</div>
                    </td>
                    <td>{entry.academic_year?.label ?? "—"}</td>
                    <td>
                      <span className={stateClass(entry.etat)}>{STATE_LABEL[entry.etat]}</span>
                    </td>
                    <td>{entry.publication_version}</td>
                    <td>
                      {dateLabel(entry.application_opens_at)} →{" "}
                      {dateLabel(entry.application_closes_at)}
                    </td>
                    <td>
                      <div className={styles.actions}>
                        {entry.etat !== "ouvert" && entry.etat !== "cloture" ? (
                          <button
                            type="button"
                            className={styles.button}
                            disabled={busyId !== null}
                            onClick={() => void act(entry, "publish")}
                          >
                            {busyId === entry.id ? "Traitement…" : "Publier"}
                          </button>
                        ) : null}
                        {(entry.is_published || entry.etat !== "archive") ? (
                          <ActionMenu
                            label={"Plus d'actions : " + (entry.program?.name ?? "formation")}
                            items={[
                              ...(entry.is_published ? [{ label: "Dépublier", disabled: busyId !== null, onSelect: () => void act(entry, "unpublish") }] : []),
                              ...(entry.etat !== "archive" ? [{ label: "Archiver", danger: true, disabled: busyId !== null, onSelect: () => void act(entry, "archive") }] : []),
                            ]}
                          />
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!entries.length ? (
            <EmptyState title="Aucune entrée de catalogue" description="Créez une première entrée, publiée quand vous le décidez." action={<button type="button" className={styles.button} onClick={() => setShowForm(true)}>Nouvelle entrée</button>} />
          ) : null}

          <Modal isOpen={showForm} onClose={() => setShowForm(false)} title="Nouvelle entrée" size="lg">
          <form onSubmit={createEntry} className={styles.manager}>
            <div className={styles.formGrid}>
              <label className={styles.field}>
                Formation
                <select
                  className={styles.select}
                  value={programId}
                  onChange={(event) => setProgramId(event.target.value)}
                  required
                >
                  <option value="">Choisir une formation</option>
                  {programOptions.map((program) => (
                    <option key={program.id} value={program.id}>
                      {program.name} ({program.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                Année académique
                <select
                  className={styles.select}
                  value={yearId}
                  onChange={(event) => setYearId(event.target.value)}
                  required
                >
                  <option value="">Choisir une année</option>
                  {yearOptions.map((year) => (
                    <option key={year.id} value={year.id}>
                      {year.label}
                      {year.is_current ? " (en cours)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                Ouverture des candidatures
                <input
                  className={styles.input}
                  type="datetime-local"
                  value={opensAt}
                  onChange={(event) => setOpensAt(event.target.value)}
                />
              </label>
              <label className={styles.field}>
                Clôture des candidatures
                <input
                  className={styles.input}
                  type="datetime-local"
                  value={closesAt}
                  onChange={(event) => setClosesAt(event.target.value)}
                />
              </label>
              <label className={styles.field}>
                Frais de candidature (GNF)
                <input
                  className={styles.input}
                  type="number"
                  min={0}
                  step={1}
                  value={fee}
                  onChange={(event) => setFee(event.target.value)}
                />
              </label>
              <label className={styles.field}>
                Capacité maximale (interne)
                <input
                  className={styles.input}
                  type="number"
                  min={1}
                  step={1}
                  value={maxApplications}
                  onChange={(event) => setMaxApplications(event.target.value)}
                />
              </label>
              <label className={styles.field}>
                Pièces requises (une par ligne)
                <textarea
                  className={styles.textarea}
                  value={documents}
                  onChange={(event) => setDocuments(event.target.value)}
                  placeholder={"Diplôme du baccalauréat\nRelevé de notes"}
                />
              </label>
              <label className={styles.field}>
                Conditions / prérequis validés
                <textarea
                  className={styles.textarea}
                  value={prerequisites}
                  onChange={(event) => setPrerequisites(event.target.value)}
                />
              </label>
              <label className={styles.field}>
                E-mail de contact public
                <input
                  className={styles.input}
                  type="email"
                  value={contactEmail}
                  onChange={(event) => setContactEmail(event.target.value)}
                />
              </label>
              <label className={styles.field}>
                Téléphone de contact public
                <input
                  className={styles.input}
                  type="tel"
                  value={contactPhone}
                  onChange={(event) => setContactPhone(event.target.value)}
                />
              </label>
            </div>
            <div className={styles.actions}>
              <button type="button" className={styles.buttonSecondary} onClick={() => setShowForm(false)}>Annuler</button>
              <button
                type="submit"
                className={styles.button}
                disabled={creating || !programId || !yearId}
              >
                {creating ? "Création…" : "Créer"}
              </button>
            </div>
          </form>
          </Modal>
        </>
      ) : null}
    </article>
  );
}
