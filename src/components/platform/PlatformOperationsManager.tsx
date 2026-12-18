"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  MANUAL_PROVISIONING_STEPS,
  PROVISIONING_STEP_LABEL,
  SUBSCRIPTION_STATUS_LABEL,
  allowedSubscriptionTransitions,
  checkTransitionReason,
  provisioningStepActionable,
  transitionReasonRequired,
} from "@/lib/platform-operations";
import { PROVISIONING_STEPS, type ProvisioningStep } from "@/lib/provisioning";
import type { SubscriptionStatus } from "@/lib/subscription-lifecycle";
import styles from "./PlatformConsole.module.css";

/**
 * Écran opérateur plateforme (#210/#213), dev uniquement (layout
 * serveur + routes revérifiées). Transitions d'abonnement et
 * avancement de provisionnement via les routes plateforme existantes :
 * motif obligatoire pour suspendre/résilier, étapes manuelles
 * (invitation Directeur, acceptation) jamais exécutées ici, aucun
 * e-mail réel. Un tenant n'a pas accès à cet écran ni à ces routes.
 */

type Subscription = {
  id: string;
  status: SubscriptionStatus;
  current_period_end: string | null;
  trial_end: string | null;
  contract_rule_validated: boolean;
  suspension_reason: string | null;
};

type School = {
  id: string;
  name: string;
  slug: string;
  status: string;
  is_demo: boolean;
  subscription: Subscription | null;
};

type RunStep = {
  step: ProvisioningStep;
  status: string;
  detail: string | null;
};

type Run = {
  id: string;
  school_id: string | null;
  slug: string;
  plan_code: string;
  status: string;
  steps: RunStep[];
};

const ERROR_LABEL: Record<string, string> = {
  role_dev_requis: "Accès refusé : cet écran est réservé à l’opérateur plateforme.",
  session_invalide: "Session invalide : reconnectez-vous.",
  fonctionnalite_non_deployee:
    "Fonctionnalité non déployée : les migrations abonnements/provisionnement ne sont pas encore appliquées.",
  motif_transition_requis: "Un motif est obligatoire pour suspendre ou résilier.",
  transition_abonnement_interdite: "Transition interdite depuis l’état actuel.",
  transition_concurrente: "État modifié entre-temps : rechargez avant de réessayer.",
  abonnement_introuvable: "Aucun abonnement pour cet établissement.",
  etape_manuelle: "Étape manuelle : elle se fait selon le runbook, pas depuis cet écran.",
  etape_precedente_incomplete: "Une étape précédente n’est pas terminée.",
  periode_abonnement_requise: "Indiquez la fin de période fournie par l’opérateur.",
  entitlements_absents: "Entitlements absents pour ce tenant.",
  isolation_non_prouvee: "Isolation non prouvée : vérifiez le tenant avant de continuer.",
};

function label(error: string): string {
  return ERROR_LABEL[error] ?? "Opération impossible. Réessayez.";
}

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(body.error ?? "operations_indisponibles");
  return body as T;
}

export default function PlatformOperationsManager() {
  const [schools, setSchools] = useState<School[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [selectedSchoolId, setSelectedSchoolId] = useState("");
  const [toStatus, setToStatus] = useState("");
  const requestVersion = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestVersion.current;
    setLoading(true);
    try {
      const data = await fetch("/api/platform/operations", {
        credentials: "same-origin",
        cache: "no-store",
      }).then((response) =>
        readJson<{ schools: School[]; provisioning_runs: Run[] }>(response)
      );
      if (requestId === requestVersion.current) {
        setSchools(data.schools);
        setRuns(data.provisioning_runs);
        setError("");
      }
    } catch (err) {
      if (requestId === requestVersion.current) {
        setError(label(err instanceof Error ? err.message : ""));
      }
    } finally {
      if (requestId === requestVersion.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      requestVersion.current += 1;
    };
  }, [load]);

  const selected = schools.find((school) => school.id === selectedSchoolId) ?? null;
  const transitions = selected?.subscription
    ? allowedSubscriptionTransitions(selected.subscription.status)
    : [];

  async function transition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected?.subscription || !toStatus) return;
    const form = new FormData(event.currentTarget);
    const reason = String(form.get("reason") ?? "").trim();
    if (!checkTransitionReason(toStatus, reason)) {
      setError(label("motif_transition_requis"));
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await fetch("/api/platform/subscriptions/transition", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          school_id: selected.id,
          to_status: toStatus,
          reason: reason || undefined,
        }),
      }).then((response) =>
        readJson<{ from_status: string; to_status: string; replayed: boolean }>(response)
      );
      setNotice(
        result.replayed
          ? "Déjà dans cet état : aucun changement."
          : `Abonnement de ${selected.name} : ${result.from_status} → ${result.to_status}, transition tracée.`
      );
      setToStatus("");
      await load();
    } catch (err) {
      setError(label(err instanceof Error ? err.message : ""));
    } finally {
      setBusy(false);
    }
  }

  async function advance(run: Run, step: ProvisioningStep, periodEnd: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await fetch("/api/platform/provisioning/advance", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          run_id: run.id,
          step,
          ...(step === "create_subscription"
            ? { current_period_end: periodEnd, status: "trial" }
            : {}),
        }),
      }).then((response) =>
        readJson<{ replayed: boolean; detail?: string; complete: boolean }>(response)
      );
      setNotice(
        result.replayed
          ? "Étape déjà terminée : aucun doublon."
          : (result.detail ?? "Étape terminée et journalisée.")
      );
      await load();
    } catch (err) {
      setError(label(err instanceof Error ? err.message : ""));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.eyebrow}>Super Admin · Opérateur plateforme</p>
          <h1 className={styles.title}>Abonnements et provisionnement</h1>
          <p className={styles.lead}>
            Transitions d’abonnement tracées avec motif et avancement
            idempotent des provisionnements. Réservé à l’opérateur
            plateforme : un établissement ne peut ni s’activer, ni se
            suspendre, ni se résilier lui-même.
          </p>
        </div>
      </header>

      {error && <p className={styles.error}>{error}</p>}
      {notice && <p className={styles.notice}>{notice}</p>}
      {loading ? (
        <div className={styles.empty}>Chargement des opérations plateforme…</div>
      ) : (
        <>
          <section className={styles.panel}>
            <div className={styles.panelHeader}>
              <div>
                <h2 className={styles.panelTitle}>Transition d’abonnement</h2>
                <p className={styles.panelHint}>
                  Motif obligatoire pour suspendre ou résilier. Aucune
                  suspension automatique sans règle contractuelle validée.
                </p>
              </div>
            </div>
            <div className={styles.panelBody}>
              {schools.length === 0 ? (
                <div className={styles.empty}>Aucun établissement pour le moment.</div>
              ) : (
                <form className={styles.toolbar} onSubmit={transition}>
                  <label className={styles.field}>
                    Établissement
                    <select
                      className={styles.select}
                      value={selectedSchoolId}
                      onChange={(event) => {
                        setSelectedSchoolId(event.currentTarget.value);
                        setToStatus("");
                      }}
                      required
                    >
                      <option value="">Choisir…</option>
                      {schools.map((school) => (
                        <option key={school.id} value={school.id}>
                          {school.name} ({school.slug})
                          {school.subscription
                            ? ` — ${SUBSCRIPTION_STATUS_LABEL[school.subscription.status]}`
                            : " — sans abonnement"}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selected && !selected.subscription && (
                    <p className={styles.muted}>
                      Aucun abonnement : il se crée via le provisionnement,
                      pas depuis cet écran.
                    </p>
                  )}
                  {selected?.subscription && (
                    <>
                      <label className={styles.field}>
                        Nouvel état
                        <select
                          className={styles.select}
                          value={toStatus}
                          onChange={(event) => setToStatus(event.currentTarget.value)}
                          required
                        >
                          <option value="">Choisir…</option>
                          {transitions.map((status) => (
                            <option key={status} value={status}>
                              {SUBSCRIPTION_STATUS_LABEL[status]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className={styles.field}>
                        Motif{transitionReasonRequired(toStatus) ? " (obligatoire)" : ""}
                        <input
                          name="reason"
                          className={styles.input}
                          maxLength={500}
                          required={transitionReasonRequired(toStatus)}
                        />
                      </label>
                      <button
                        type="submit"
                        className={styles.button}
                        disabled={busy || transitions.length === 0}
                      >
                        {busy ? "Transition…" : "Appliquer la transition"}
                      </button>
                      {transitions.length === 0 && (
                        <p className={styles.muted}>
                          État terminal : aucune transition possible.
                        </p>
                      )}
                    </>
                  )}
                </form>
              )}
            </div>
          </section>

          <section className={styles.panel}>
            <div className={styles.panelHeader}>
              <div>
                <h2 className={styles.panelTitle}>Provisionnements</h2>
                <p className={styles.panelHint}>
                  Étapes serveur idempotentes et journalisées. Invitation du
                  Directeur et porte d’acceptation restent manuelles selon
                  le runbook : aucun e-mail réel n’est envoyé ici.
                </p>
              </div>
            </div>
            <div className={styles.panelBody}>
              {runs.length === 0 ? (
                <div className={styles.empty}>Aucun provisionnement en cours.</div>
              ) : (
                runs.map((run) => {
                  const statuses = Object.fromEntries(
                    run.steps.map((step) => [step.step, step.status])
                  ) as Partial<Record<ProvisioningStep, string>>;
                  return (
                    <div key={run.id} className={styles.editor}>
                      <p className={styles.primaryText}>
                        {run.slug} · plan {run.plan_code} · {run.status}
                      </p>
                      <ul className={styles.moduleList}>
                        {PROVISIONING_STEPS.map((step) => {
                          const row = run.steps.find((entry) => entry.step === step);
                          const manual = MANUAL_PROVISIONING_STEPS.has(step);
                          const actionable = provisioningStepActionable(step, statuses);
                          return (
                            <li key={step} className={styles.moduleRow}>
                              <span>
                                {PROVISIONING_STEP_LABEL[step]}
                                <span className={styles.secondaryText}>
                                  {" "}
                                  — {row?.status ?? "pending"}
                                  {row?.detail ? ` · ${row.detail}` : ""}
                                  {manual ? " · à faire selon le runbook" : ""}
                                </span>
                              </span>
                              {actionable && step !== "create_subscription" && (
                                <button
                                  type="button"
                                  className={styles.buttonSecondary}
                                  disabled={busy}
                                  onClick={() => advance(run, step, "")}
                                >
                                  Exécuter
                                </button>
                              )}
                              {actionable && step === "create_subscription" && (
                                <form
                                  className={styles.toolbar}
                                  onSubmit={(event) => {
                                    event.preventDefault();
                                    const form = new FormData(event.currentTarget);
                                    const end = String(form.get("period_end") ?? "");
                                    void advance(
                                      run,
                                      step,
                                      end ? new Date(end).toISOString() : ""
                                    );
                                  }}
                                >
                                  <label className={styles.field}>
                                    Fin de période (opérateur)
                                    <input
                                      name="period_end"
                                      type="date"
                                      required
                                      className={styles.input}
                                    />
                                  </label>
                                  <button
                                    type="submit"
                                    className={styles.buttonSecondary}
                                    disabled={busy}
                                  >
                                    Créer l’abonnement
                                  </button>
                                </form>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
