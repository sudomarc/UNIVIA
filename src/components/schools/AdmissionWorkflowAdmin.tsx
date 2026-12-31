"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  parseAdmissionWorkflowDefinition,
  canonicalAdmissionWorkflowDefinition,
} from "@/lib/admission-workflow-definition";
import { createAdmissionWorkflowPublicationIdentity } from "@/lib/admission-workflow-publication-key";
import type {
  WorkflowDefinition,
  WorkflowSimulationResult,
  WorkflowSimulationStep,
} from "@/lib/workflow-engine";
import { EmptyState } from "@/components/ui/EmptyState";
import styles from "@/components/schools/SchoolWorkspace.module.css";

type WorkflowRecord = {
  id: string;
  school_id: string;
  workflow_key: string;
  draft_definition: WorkflowDefinition;
  active_version_id: string | null;
  updated_at: string;
};

type WorkflowVersion = {
  id: string;
  workflow_id: string;
  school_id: string;
  version: number;
  published_by: string;
  published_at: string;
};

type WorkflowDetail = {
  workflow: WorkflowRecord;
  versions: WorkflowVersion[];
};

type WorkflowListItem = Pick<WorkflowRecord, "id" | "workflow_key" | "active_version_id" | "updated_at">;

class WorkflowRequestError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string) {
    super(workflowErrorLabel(code, status));
    this.status = status;
    this.code = code;
  }
}

function workflowErrorLabel(code: string, status: number): string {
  const labels: Record<string, string> = {
    fonctionnalite_non_deployee: "La gestion des workflows n’est pas encore déployée sur cet établissement.",
    permission_admissions_requise: "Votre rôle ne permet pas de gérer les workflows Admissions.",
    module_non_inclus: "Le module Admissions n’est pas activé pour cet établissement.",
    workflow_existant: "Cette clé de workflow existe déjà dans l’établissement.",
    workflow_introuvable: "Ce workflow n’existe plus ou n’est pas accessible.",
    workflow_introuvable_ou_cle_modifiee: "La clé du workflow est immuable après sa création.",
    cle_idempotence_reutilisee: "Cette publication correspond à un contenu différent. Modifiez le brouillon puis réessayez.",
    publication_concurrente_reessayer: "Une publication concurrente a eu lieu. Rechargez les versions avant de réessayer.",
    version_ou_workflow_introuvable: "La version à activer n’est plus disponible.",
    activation_concurrente_reessayer: "Une activation concurrente a eu lieu. Rechargez le workflow.",
    version_introuvable: "La version choisie n’existe plus.",
    brouillon_invalide: "Le brouillon enregistré n’est pas valide pour les Admissions.",
    corps_invalide: "Le JSON est invalide ou trop volumineux.",
    definition_json_invalide: "Le JSON est syntaxiquement invalide.",
    definition_invalide: "La définition JSON du workflow est invalide.",
    definition_workflow_invalide: "La définition doit être un objet JSON de workflow.",
    definition_workflow_trop_volumineuse: "La définition dépasse la taille maximale autorisée.",
    type_dossier_non_compatible: "Seuls les workflows de dossiers Admissions sont acceptés ici.",
    etat_initial_admissions_non_compatible: "L’état initial Admissions doit être « draft ».",
    etat_admissions_non_compatible: "Un état n’est pas pris en charge par le cycle Admissions.",
    etats_workflow_invalides: "Les états doivent être uniques et inclure l’état initial.",
    transitions_workflow_invalides: "Une transition est incomplète ou invalide.",
    motif_transition_non_supporte: "Le motif n’est pas pris en charge pour cette permission de transition.",
    permission_admissions_non_compatible: "Une permission n’est pas prise en charge par les règles Admissions actuelles.",
    transition_admissions_non_compatible: "Une transition n’est pas prise en charge par les règles Admissions actuelles.",
    transition_admissions_ambigue: "Deux transitions déclarent la même paire d’états.",
    workflow_indisponible: "Le workflow est temporairement indisponible.",
    workflows_indisponibles: "La liste des workflows est temporairement indisponible.",
    simulation_invalide: "Les étapes de simulation sont invalides.",
    trop_de_requetes: "Trop de demandes rapprochées. Réessayez dans un instant.",
  };
  if (status === 401) return "Votre session a expiré. Reconnectez-vous.";
  if (status === 403 && !labels[code]) return "Accès refusé : vérifiez votre rôle et l’abonnement Admissions.";
  return labels[code] ?? "Une erreur est survenue. Réessayez.";
}

async function requestJson<T>(response: Response): Promise<T> {
  const body: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = body && typeof body === "object" && "error" in body
      && typeof body.error === "string"
      ? body.error
      : "erreur";
    throw new WorkflowRequestError(response.status, code);
  }
  return body as T;
}

function parseDefinitionText(value: string) {
  try {
    return parseAdmissionWorkflowDefinition(JSON.parse(value) as unknown);
  } catch {
    return { ok: false as const, error: "definition_json_invalide" };
  }
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date inconnue";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeZone: "Africa/Conakry",
  }).format(date);
}

export default function AdmissionWorkflowAdmin({
  slug,
}: {
  slug: string;
}) {
  const base = `/api/schools/${encodeURIComponent(slug)}/admissions/workflows`;
  const [workflows, setWorkflows] = useState<WorkflowListItem[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<WorkflowDetail | null>(null);
  const [draftText, setDraftText] = useState("");
  const [createText, setCreateText] = useState("");
  const [simulationText, setSimulationText] = useState("[]");
  const [simulationVersion, setSimulationVersion] = useState("");
  const [simulation, setSimulation] = useState<WorkflowSimulationResult | null>(null);
  const [pendingActivation, setPendingActivation] = useState<WorkflowVersion | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [listRevision, setListRevision] = useState(0);
  const [detailRevision, setDetailRevision] = useState(0);
  const [loadedDetailId, setLoadedDetailId] = useState("");

  const parsedDraft = useMemo(() => parseDefinitionText(draftText), [draftText]);
  const parsedCreate = useMemo(() => parseDefinitionText(createText), [createText]);
  const canonicalDraft = parsedDraft.ok
    ? canonicalAdmissionWorkflowDefinition(parsedDraft.definition)
    : null;
  const canonicalSavedDraft = detail
    ? canonicalAdmissionWorkflowDefinition(detail.workflow.draft_definition)
    : null;
  const draftDirty = canonicalDraft !== null && canonicalDraft !== canonicalSavedDraft;
  const draftIdChanged = parsedDraft.ok
    && Boolean(detail)
    && parsedDraft.definition.id !== detail?.workflow.workflow_key;
  const loadingDetail = Boolean(selectedId && loadedDetailId !== selectedId);
  const selectedDetail = loadedDetailId === selectedId
    && detail?.workflow.id === selectedId
    ? detail
    : null;

  function refreshList() {
    setLoadingList(true);
    setError("");
    setListRevision((revision) => revision + 1);
    if (selectedId) refreshDetail();
  }

  function refreshDetail() {
    setLoadedDetailId("");
    setDetailRevision((revision) => revision + 1);
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const result = await requestJson<{ workflows: WorkflowListItem[] }>(
          await fetch(base, { credentials: "same-origin", cache: "no-store" }),
        );
        if (!active) return;
        setWorkflows(result.workflows);
        setSelectedId((current) => result.workflows.some((workflow) => workflow.id === current)
          ? current
          : result.workflows[0]?.id ?? "");
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "La liste des workflows est indisponible.");
      } finally {
        if (active) setLoadingList(false);
      }
    })();
    return () => { active = false; };
  }, [base, listRevision]);

  useEffect(() => {
    if (!selectedId) return;

    let active = true;
    void (async () => {
      try {
        const result = await requestJson<WorkflowDetail>(
          await fetch(`${base}/${encodeURIComponent(selectedId)}`, {
            credentials: "same-origin",
            cache: "no-store",
          }),
        );
        if (!active) return;
        setDetail(result);
        setDraftText(JSON.stringify(result.workflow.draft_definition, null, 2));
        setSimulationVersion("");
        setSimulation(null);
        setPendingActivation(null);
        setLoadedDetailId(selectedId);
      } catch (cause) {
        if (active) {
          setDetail(null);
          setError(cause instanceof Error ? cause.message : "Le workflow est indisponible.");
          setLoadedDetailId(selectedId);
        }
      }
    })();
    return () => { active = false; };
  }, [base, selectedId, detailRevision]);

  async function createWorkflow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!parsedCreate.ok || busy) {
      setError(parsedCreate.ok ? "" : workflowErrorLabel(parsedCreate.error, 400));
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await requestJson<{ workflow: WorkflowRecord }>(
        await fetch(base, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ definition: parsedCreate.definition }),
        }),
      );
      setCreateText("");
      setShowCreate(false);
      setSelectedId(result.workflow.id);
      setLoadingList(true);
      setListRevision((revision) => revision + 1);
      setNotice("Brouillon de workflow créé pour cet établissement.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le workflow n’a pas pu être créé.");
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || !parsedDraft.ok || busy) {
      if (!parsedDraft.ok) setError(workflowErrorLabel(parsedDraft.error, 400));
      return;
    }
    if (draftIdChanged) {
      setError("La clé du workflow ne peut pas être modifiée après sa création.");
      return;
    }
    if (!draftDirty) {
      setNotice("Le brouillon est déjà enregistré.");
      setError("");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      await requestJson<{ workflow: WorkflowRecord }>(
        await fetch(`${base}/${encodeURIComponent(detail.workflow.id)}`, {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ definition: parsedDraft.definition }),
        }),
      );
      setNotice("Brouillon enregistré. Les dossiers existants conservent leur version liée.");
      setLoadingList(true);
      setListRevision((revision) => revision + 1);
      refreshDetail();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le brouillon n’a pas pu être enregistré.");
    } finally {
      setBusy(false);
    }
  }

  async function publishDraft() {
    if (!detail || !parsedDraft.ok || draftDirty || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const identity = await createAdmissionWorkflowPublicationIdentity(
        detail.workflow.id,
        detail.workflow.draft_definition,
      );
      if (!identity) {
        throw new Error("Impossible de préparer les identifiants stables de publication.");
      }
      const result = await requestJson<{ version: { version: number }; idempotent: boolean }>(
        await fetch(`${base}/${encodeURIComponent(detail.workflow.id)}/publish`, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Idempotency-Key": identity.idempotencyKey,
            "X-Workflow-Content-Hash": identity.contentHash,
          },
        }),
      );
      setNotice(result.idempotent
        ? `La version ${result.version.version} était déjà publiée.`
        : `Version ${result.version.version} publiée. Elle n’est pas activée automatiquement.`);
      refreshDetail();
      setLoadingList(true);
      setListRevision((revision) => revision + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La publication n’a pas pu être enregistrée.");
    } finally {
      setBusy(false);
    }
  }

  async function activateVersion(version: WorkflowVersion) {
    if (!detail || busy || version.id === detail.workflow.active_version_id) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await requestJson(
        await fetch(`${base}/${encodeURIComponent(detail.workflow.id)}/activate`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ version_id: version.id }),
        }),
      );
      setNotice(`La version ${version.version} est maintenant active. Les dossiers existants gardent leur snapshot.`);
      setPendingActivation(null);
      refreshDetail();
      setLoadingList(true);
      setListRevision((revision) => revision + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La version n’a pas pu être activée.");
    } finally {
      setBusy(false);
    }
  }

  async function simulate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || busy) return;
    let steps: unknown;
    try {
      steps = JSON.parse(simulationText) as unknown;
      if (!Array.isArray(steps)) throw new Error("array_required");
    } catch {
      setError("Les étapes de simulation doivent être un tableau JSON.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    setSimulation(null);
    try {
      const response = await fetch(`${base}/${encodeURIComponent(detail.workflow.id)}/simulate`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(simulationVersion ? { version: Number(simulationVersion) } : {}),
          steps: steps as WorkflowSimulationStep[],
        }),
      });
      const body: unknown = await response.json().catch(() => ({}));
      if (!response.ok && response.status !== 422) {
        const code = body && typeof body === "object" && "error" in body
          && typeof body.error === "string"
          ? body.error
          : "erreur";
        throw new WorkflowRequestError(response.status, code);
      }
      if (!body || typeof body !== "object" || !("simulation" in body)) {
        throw new Error("Le résultat de simulation est invalide.");
      }
      setSimulation(body.simulation as WorkflowSimulationResult);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La simulation n’a pas pu être exécutée.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="admission-workflows-title">
      <header className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle} id="admission-workflows-title">Workflows Admissions</h2>
          <p className={styles.panelHint}>
            Brouillons tenant-scoped, publication versionnée et activation explicite.
            La simulation utilise des capacités hypothétiques, pas les droits de la session.
          </p>
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.buttonSecondary}
            onClick={refreshList}
            disabled={loadingList || busy}
          >
            Actualiser
          </button>
          <button
            type="button"
            className={styles.button}
            onClick={() => setShowCreate((show) => !show)}
            aria-expanded={showCreate}
          >
            {showCreate ? "Fermer le formulaire" : "Nouveau workflow"}
          </button>
        </div>
      </header>
      <div className={styles.panelBody}>
        {error ? <p role="alert" className={styles.error}>{error}</p> : null}
        {notice ? <p role="status" className={styles.success}>{notice}</p> : null}

        {showCreate ? (
          <form onSubmit={createWorkflow} className={styles.manager}>
            <label className={styles.field} htmlFor="admission-workflow-create-json">
              Définition du workflow (JSON)
              <textarea
                id="admission-workflow-create-json"
                className={styles.textarea}
                rows={10}
                spellCheck={false}
                value={createText}
                onChange={(event) => setCreateText(event.target.value)}
                aria-invalid={Boolean(createText.trim() && !parsedCreate.ok)}
                aria-describedby={`admission-workflow-create-help${createText.trim() && !parsedCreate.ok ? " admission-workflow-create-error" : ""}`}
                placeholder="Collez une définition JSON Admissions complète."
              />
            </label>
            <p id="admission-workflow-create-help" className={styles.hint}>
              Le JSON doit déclarer id, caseType « admissions », version, initialState, states et au moins une transition.
              Le serveur valide les états, transitions et permissions actuellement compatibles; l’activation peut modifier
              le parcours des nouvelles candidatures et doit être validée par l’établissement.
            </p>
            {createText.trim() && !parsedCreate.ok ? (
              <p id="admission-workflow-create-error" role="alert" className={styles.hint}>
                {workflowErrorLabel(parsedCreate.error, 400)}
              </p>
            ) : null}
            <div className={styles.actions}>
              <button type="submit" className={styles.button} disabled={busy || !parsedCreate.ok}>
                {busy ? "Création…" : "Créer le brouillon"}
              </button>
            </div>
          </form>
        ) : null}

        <div className={styles.formGrid} style={{ marginTop: 16 }}>
          <label className={styles.field} htmlFor="admission-workflow-select">
            Workflow de cet établissement
            <select
              id="admission-workflow-select"
              className={styles.select}
              value={selectedId}
              onChange={(event) => {
                setError("");
                setNotice("");
                setLoadedDetailId("");
                setSimulationVersion("");
                setSimulation(null);
                setPendingActivation(null);
                setSelectedId(event.target.value);
              }}
              disabled={loadingList || !workflows.length}
            >
              {!workflows.length ? <option value="">Aucun workflow</option> : null}
              {workflows.map((workflow) => (
                <option key={workflow.id} value={workflow.id}>{workflow.workflow_key}</option>
              ))}
            </select>
          </label>
          {selectedDetail ? (
            <div>
              <span className={styles.meta}>État actif</span>
              <p className={styles.name}>
                {selectedDetail.workflow.active_version_id
                  ? `Version ${selectedDetail.versions.find((version) => version.id === selectedDetail.workflow.active_version_id)?.version ?? "—"}`
                  : "Aucune version active"}
              </p>
            </div>
          ) : null}
        </div>

        {loadingList || loadingDetail ? <p role="status" className={styles.hint}>Chargement des workflows…</p> : null}
        {!error && !loadingList && !loadingDetail && !workflows.length ? (
          <EmptyState
            title="Aucun workflow Admissions"
            description="Créez un brouillon déclaratif pour cet établissement. Sa publication et son activation resteront deux actions distinctes."
          />
        ) : null}

        {selectedDetail ? (
          <div className={styles.manager} style={{ marginTop: 20 }}>
            <form onSubmit={saveDraft} className={styles.manager}>
              <div>
                <h3 className={styles.panelTitle}>Brouillon · {selectedDetail.workflow.workflow_key}</h3>
                <p className={styles.panelHint}>
                  La clé est fixe. Un brouillon modifié n’affecte pas les versions déjà liées aux dossiers.
                  La version est attribuée au moment de publier.
                </p>
              </div>
              <label className={styles.field} htmlFor="admission-workflow-draft-json">
                Définition JSON
                <textarea
                  id="admission-workflow-draft-json"
                  className={styles.textarea}
                  rows={16}
                  spellCheck={false}
                  value={draftText}
                  onChange={(event) => setDraftText(event.target.value)}
                  aria-describedby="admission-workflow-draft-help"
                  aria-invalid={!parsedDraft.ok}
                />
              </label>
              <p
                id="admission-workflow-draft-help"
                role={parsedDraft.ok ? undefined : "alert"}
                className={styles.hint}
              >
                {draftIdChanged
                  ? "La valeur id doit rester identique à la clé créée."
                  : parsedDraft.ok
                    ? draftDirty ? "Modifications non enregistrées." : "Brouillon enregistré."
                    : workflowErrorLabel(parsedDraft.error, 400)}
              </p>
              <div className={styles.actions}>
                <button type="submit" className={styles.buttonSecondary} disabled={busy || !parsedDraft.ok || !draftDirty || draftIdChanged}>
                  Enregistrer le brouillon
                </button>
                <button
                  type="button"
                  className={styles.button}
                  disabled={busy || !parsedDraft.ok || draftDirty || draftIdChanged}
                  onClick={() => void publishDraft()}
                >
                  {busy ? "Traitement…" : "Publier le brouillon"}
                </button>
              </div>
            </form>

            <section aria-labelledby="admission-workflow-versions-title">
              <h3 className={styles.panelTitle} id="admission-workflow-versions-title">Versions publiées</h3>
              {selectedDetail.versions.length ? (
                <ol className={styles.moduleList}>
                  {selectedDetail.versions.map((version) => {
                    const active = version.id === selectedDetail.workflow.active_version_id;
                    return (
                      <li className={styles.moduleRow} key={version.id}>
                        <div className={styles.listMain}>
                          <strong>Version {version.version}{active ? " · Active" : ""}</strong>
                          <span className={styles.meta}>Publiée le {formatDate(version.published_at)}</span>
                        </div>
                        <button
                          type="button"
                          className={styles.buttonSecondary}
                          disabled={busy || active}
                          onClick={() => setPendingActivation(version)}
                        >
                          {active ? "Activée" : "Activer"}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className={styles.hint}>Aucune version publiée. La publication ne l’active pas automatiquement.</p>
              )}
              {pendingActivation ? (
                <div className={styles.panelBody} role="group" aria-label="Confirmation d’activation">
                  <p>
                    Activer la version {pendingActivation.version} pour les nouvelles candidatures de cet établissement ?
                    Les dossiers existants conservent leur version liée.
                  </p>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.button}
                      disabled={busy}
                      onClick={() => void activateVersion(pendingActivation)}
                    >
                      Confirmer l’activation
                    </button>
                    <button
                      type="button"
                      className={styles.buttonSecondary}
                      disabled={busy}
                      onClick={() => setPendingActivation(null)}
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              ) : null}
            </section>

            <form onSubmit={simulate} className={styles.manager}>
              <div>
                <h3 className={styles.panelTitle}>Simuler un parcours</h3>
                <p className={styles.panelHint}>
                  Les permissions de chaque étape sont des hypothèses de test; la simulation n’autorise ni ne modifie un dossier.
                </p>
              </div>
              <label className={styles.field} htmlFor="admission-workflow-simulation-version">
                Définition à simuler
                <select
                  id="admission-workflow-simulation-version"
                  className={styles.select}
                  value={simulationVersion}
                  onChange={(event) => {
                    setSimulationVersion(event.target.value);
                    setSimulation(null);
                  }}
                >
                  <option value="">Brouillon actuel</option>
                  {selectedDetail.versions.map((version) => (
                    <option key={version.id} value={version.version}>Version {version.version}</option>
                  ))}
                </select>
              </label>
              <label className={styles.field} htmlFor="admission-workflow-simulation-steps">
                Étapes JSON (tableau)
                <textarea
                  id="admission-workflow-simulation-steps"
                  className={styles.textarea}
                  rows={8}
                  spellCheck={false}
                  value={simulationText}
                  onChange={(event) => {
                    setSimulationText(event.target.value);
                    setSimulation(null);
                  }}
                  placeholder={'[{"transitionId":"review","actorPermissions":["admissions.write"]}]'}
                />
              </label>
              <div className={styles.actions}>
                <button
                  type="submit"
                  className={styles.buttonSecondary}
                  disabled={busy || (!simulationVersion && (draftDirty || !parsedDraft.ok))}
                >
                  {busy ? "Simulation…" : "Exécuter la simulation"}
                </button>
              </div>
              {!simulationVersion && draftDirty ? (
                <p className={styles.hint}>Enregistrez le brouillon avant de simuler sa version persistée.</p>
              ) : null}
              {!simulationVersion && !parsedDraft.ok ? (
                <p className={styles.hint}>Corrigez la définition JSON avant de simuler le brouillon.</p>
              ) : null}
              {simulation ? (
                <div role="status" aria-label="Résultat de simulation" className={styles.panel}>
                  <div className={styles.panelBody}>
                    <strong className={simulation.ok ? styles.statusSuccess : styles.statusWarning}>
                      {simulation.ok ? `Parcours valide · état final : ${simulation.finalState}` : `Parcours refusé · ${simulation.error}`}
                    </strong>
                    <pre style={{ overflowX: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                      {JSON.stringify(simulation, null, 2)}
                    </pre>
                  </div>
                </div>
              ) : null}
            </form>
          </div>
        ) : null}
      </div>
    </section>
  );
}
