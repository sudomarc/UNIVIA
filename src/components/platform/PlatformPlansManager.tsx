"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import styles from "./PlatformConsole.module.css";

type PlanModule = {
  module_id: string;
  is_included: boolean;
  modules: { id?: string; code: string; name: string; category: string; description?: string | null; is_core?: boolean } | null;
};

type Plan = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  price_monthly_gnf: number | null;
  price_yearly_gnf: number | null;
  max_schools: number;
  max_users_per_school: number;
  max_students_per_school: number;
  max_storage_gb: number;
  is_active: boolean;
  sort_order: number;
  plan_modules?: PlanModule[];
};

const EMPTY_FORM = {
  code: "",
  name: "",
  description: "",
  price_monthly_gnf: "",
  price_yearly_gnf: "",
  max_schools: "1",
  max_users_per_school: "3",
  max_students_per_school: "100",
  max_storage_gb: "1",
};

const ERROR_LABEL: Record<string, string> = {
  session_invalide: "La session a expiré. Reconnectez-vous.",
  role_dev_requis: "Cette rubrique est réservée au Super Administrateur.",
  plans_indisponibles: "Impossible de charger les forfaits.",
  champs_invalides: "Vérifiez les champs du forfait.",
  code_plan_invalide: "Le code doit contenir uniquement des lettres minuscules et des underscores.",
  code_plan_deja_existant: "Ce code de forfait existe déjà.",
  prix_mensuel_invalide: "Le prix mensuel doit être un entier positif ou nul.",
  prix_annuel_invalide: "Le prix annuel doit être un entier positif ou nul.",
  max_ecoles_invalide: "La limite d'établissements doit être supérieure à zéro.",
  max_utilisateurs_invalide: "La limite d'utilisateurs doit être supérieure à zéro.",
  max_eleves_invalide: "La limite d'étudiants doit être supérieure à zéro.",
  max_stockage_invalide: "La limite de stockage doit être supérieure à zéro.",
  creation_plan_impossible: "La création du forfait a échoué.",
  modification_plan_impossible: "La modification du forfait a échoué.",
  module_invalide: "Le module sélectionné est invalide.",
  modules_indisponibles: "Impossible de charger les modules du forfait.",
  association_impossible: "La configuration du module n'a pas été enregistrée.",
};

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (body as { error?: string }).error ?? "erreur";
    throw new Error(ERROR_LABEL[code] ?? "Une erreur est survenue. Réessayez.");
  }
  return body as T;
}

function money(value: number | null): string {
  if (value === null) return "À définir";
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
}

export default function PlatformPlansManager() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [modules, setModules] = useState<PlanModule[]>([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [sortOrder, setSortOrder] = useState("10");
  const [loading, setLoading] = useState(true);
  const [modulesLoading, setModulesLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyModule, setBusyModule] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const selectedPlan = plans.find((plan) => plan.id === selectedId) ?? null;

  const loadPlans = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await readJson<{ plans: Plan[] }>(
        await fetch("/api/platform/plans", { credentials: "same-origin", cache: "no-store" })
      );
      setPlans(result.plans);
      setSelectedId((current) => result.plans.some((plan) => plan.id === current) ? current : result.plans[0]?.id ?? "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de charger les forfaits.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadPlans(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadPlans]);

  const loadModules = useCallback(async (planId: string) => {
    if (!planId) { setModules([]); return; }
    setModulesLoading(true);
    try {
      const result = await readJson<{ modules: PlanModule[] }>(
        await fetch(`/api/platform/plans/${encodeURIComponent(planId)}/modules`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setModules(result.modules);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de charger les modules.");
    } finally {
      setModulesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedId) {
      const timer = window.setTimeout(() => { void loadModules(selectedId); }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [loadModules, selectedId]);

  const moduleGroups = useMemo(() => {
    const groups = new Map<string, PlanModule[]>();
    for (const item of modules) {
      const category = item.modules?.category ?? "other";
      groups.set(category, [...(groups.get(category) ?? []), item]);
    }
    return [...groups.entries()];
  }, [modules]);

  function beginCreate() {
    setCreating(true);
    setEditing(false);
    setForm(EMPTY_FORM);
    setIsActive(true);
    setSortOrder(String((plans.reduce((max, item) => Math.max(max, item.sort_order ?? 0), 0) || 0) + 10));
    setError("");
    setNotice("");
  }

  function beginEdit(plan: Plan) {
    setCreating(false);
    setEditing(true);
    setForm({
      code: plan.code,
      name: plan.name,
      description: plan.description ?? "",
      price_monthly_gnf: plan.price_monthly_gnf == null ? "" : String(plan.price_monthly_gnf),
      price_yearly_gnf: plan.price_yearly_gnf == null ? "" : String(plan.price_yearly_gnf),
      max_schools: String(plan.max_schools),
      max_users_per_school: String(plan.max_users_per_school),
      max_students_per_school: String(plan.max_students_per_school),
      max_storage_gb: String(plan.max_storage_gb),
    });
    setIsActive(plan.is_active);
    setSortOrder(String(plan.sort_order));
    setError("");
    setNotice("");
  }

  function cancelEditor() {
    setCreating(false);
    setEditing(false);
    setForm(EMPTY_FORM);
  }

  function setField(key: keyof typeof EMPTY_FORM, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const payload = {
      ...(creating ? { code: form.code.trim().toLowerCase() } : {}),
      name: form.name.trim(),
      description: form.description.trim(),
      price_monthly_gnf: form.price_monthly_gnf.trim() === "" ? null : Number(form.price_monthly_gnf),
      price_yearly_gnf: form.price_yearly_gnf.trim() === "" ? null : Number(form.price_yearly_gnf),
      max_schools: Number(form.max_schools),
      max_users_per_school: Number(form.max_users_per_school),
      max_students_per_school: Number(form.max_students_per_school),
      max_storage_gb: Number(form.max_storage_gb),
      ...(!creating ? { is_active: isActive, sort_order: Number(sortOrder) } : {}),
    };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (creating) {
        const result = await readJson<{ plan: Plan }>(
          await fetch("/api/platform/plans", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        );
        setPlans((rows) => [...rows, result.plan].sort((a, b) => a.sort_order - b.sort_order));
        setSelectedId(result.plan.id);
        setNotice("Forfait créé.");
      } else if (selectedPlan) {
        const result = await readJson<{ plan: Plan }>(
          await fetch(`/api/platform/plans/${encodeURIComponent(selectedPlan.id)}`, {
            method: "PATCH",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        );
        setPlans((rows) => rows.map((row) => row.id === result.plan.id ? { ...row, ...result.plan } : row).sort((a, b) => a.sort_order - b.sort_order));
        setNotice("Forfait mis à jour.");
      }
      setCreating(false);
      setEditing(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La sauvegarde du forfait a échoué.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleModule(item: PlanModule) {
    if (!selectedPlan || busyModule) return;
    setBusyModule(item.module_id);
    setError("");
    setNotice("");
    try {
      const result = await readJson<{ plan_module: PlanModule }>(
        await fetch(`/api/platform/plans/${encodeURIComponent(selectedPlan.id)}/modules`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ module_id: item.module_id, is_included: !item.is_included }),
        })
      );
      setModules((rows) => rows.map((row) => row.module_id === item.module_id ? { ...row, ...result.plan_module } : row));
      setNotice("Configuration du module enregistrée.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La configuration du module a échoué.");
    } finally {
      setBusyModule("");
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.eyebrow}>MONÉTISATION ET DROITS D&apos;ACCÈS</p>
          <h1 className={styles.title}>Forfaits et modules</h1>
          <p className={styles.lead}>Configurez les tarifs, les quotas et les modules déjà référencés pour chaque forfait UNIVIA.</p>
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.buttonSecondary} onClick={() => void loadPlans()} disabled={loading}>Actualiser</button>
          <button type="button" className={styles.button} onClick={beginCreate}>Créer un forfait</button>
        </div>
      </header>

      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      {notice ? <p role="status" className={styles.notice}>{notice}</p> : null}

      {creating || editing ? (
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>{creating ? "Créer un forfait" : "Modifier le forfait"}</h2>
              <p className={styles.panelHint}>Les montants sont exprimés en GNF. Les quotas s&apos;appliquent par établissement, sauf le nombre maximal d&apos;établissements.</p>
            </div>
            <button type="button" className={styles.buttonSecondary} onClick={cancelEditor}>Annuler</button>
          </div>
          <form onSubmit={savePlan} className={styles.panelBody}>
            <div className={styles.editorGrid}>
              <label className={styles.field}>Code unique
                <input className={styles.input} required disabled={!creating} pattern="[a-z_]+" maxLength={32} value={form.code} onChange={(event) => setField("code", event.target.value)} placeholder="starter_plus" />
              </label>
              <label className={styles.field}>Nom
                <input className={styles.input} required maxLength={100} value={form.name} onChange={(event) => setField("name", event.target.value)} />
              </label>
              <label className={styles.field}>Description
                <input className={styles.input} maxLength={500} value={form.description} onChange={(event) => setField("description", event.target.value)} />
              </label>
              <label className={styles.field}>Prix mensuel (GNF — vide si non fixé)
                <input className={styles.input} type="number" min={0} step={1} value={form.price_monthly_gnf} placeholder="À définir" onChange={(event) => setField("price_monthly_gnf", event.target.value)} />
              </label>
              <label className={styles.field}>Prix annuel (GNF — vide si non fixé)
                <input className={styles.input} type="number" min={0} step={1} value={form.price_yearly_gnf} placeholder="À définir" onChange={(event) => setField("price_yearly_gnf", event.target.value)} />
              </label>
              <label className={styles.field}>Établissements maximum
                <input className={styles.input} type="number" min={1} step={1} required value={form.max_schools} onChange={(event) => setField("max_schools", event.target.value)} />
              </label>
              <label className={styles.field}>Utilisateurs par établissement
                <input className={styles.input} type="number" min={1} step={1} required value={form.max_users_per_school} onChange={(event) => setField("max_users_per_school", event.target.value)} />
              </label>
              <label className={styles.field}>Étudiants par établissement
                <input className={styles.input} type="number" min={1} step={1} required value={form.max_students_per_school} onChange={(event) => setField("max_students_per_school", event.target.value)} />
              </label>
              <label className={styles.field}>Stockage (Go)
                <input className={styles.input} type="number" min={1} step={1} required value={form.max_storage_gb} onChange={(event) => setField("max_storage_gb", event.target.value)} />
              </label>
              {!creating ? (
                <>
                  <label className={styles.field}>Ordre d&apos;affichage
                    <input className={styles.input} type="number" step={1} value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} />
                  </label>
                  <label className={styles.preferenceRow}>
                    <span>Forfait actif</span>
                    <input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} />
                  </label>
                </>
              ) : null}
            </div>
            <div className={styles.actions} style={{ marginTop: 16 }}>
              <button type="submit" className={styles.button} disabled={busy}>{busy ? "Enregistrement…" : creating ? "Créer le forfait" : "Enregistrer les changements"}</button>
              <button type="button" className={styles.buttonSecondary} onClick={cancelEditor} disabled={busy}>Annuler</button>
            </div>
          </form>
        </section>
      ) : null}

      <div className={styles.editorGrid}>
        {plans.map((plan) => (
          <button
            key={plan.id}
            type="button"
            className={plan.id === selectedId ? styles.planCardSelected : styles.planCard}
            onClick={() => { setSelectedId(plan.id); cancelEditor(); }}
            aria-pressed={plan.id === selectedId}
          >
            <div className={styles.planCardHeader}>
              <strong>{plan.name}</strong>
              <span className={plan.is_active ? styles.statusActive : styles.statusSuspended}>{plan.is_active ? "Actif" : "Désactivé"}</span>
            </div>
            <span className={styles.planCode}>{plan.code}</span>
            <strong className={styles.planPrice}>{money(plan.price_monthly_gnf)} <small>/ mois</small></strong>
            <span className={styles.panelHint}>{money(plan.price_yearly_gnf)} / an</span>
            <span className={styles.panelHint}>{plan.max_schools} école(s) · {plan.max_users_per_school} utilisateur(s) · {plan.max_students_per_school} étudiant(s)</span>
          </button>
        ))}
        {!loading && !plans.length ? <p className={styles.empty}>Aucun forfait enregistré.</p> : null}
      </div>

      {selectedPlan ? (
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>{selectedPlan.name} — configuration</h2>
              <p className={styles.panelHint}>{selectedPlan.description || "Aucune description."} · {selectedPlan.max_storage_gb} Go de stockage maximum</p>
            </div>
            <button type="button" className={styles.buttonSecondary} onClick={() => beginEdit(selectedPlan)}>Modifier le forfait</button>
          </div>
          <div className={styles.panelBody}>
            <div className={styles.pagination}>
              <div><strong>Modules de ce forfait</strong><p className={styles.panelHint}>Activez ou désactivez les modules déjà associés à ce forfait.</p></div>
              <span className={styles.muted}>{modules.filter((item) => item.is_included).length} inclus</span>
            </div>
            {modulesLoading ? <p className={styles.empty}>Chargement des modules…</p> : null}
            {moduleGroups.map(([category, items]) => (
              <div key={category} style={{ marginTop: 16 }}>
                <h3 className={styles.panelTitle}>{category}</h3>
                <div className={styles.moduleList}>
                  {items.map((item) => (
                    <div className={styles.moduleRow} key={item.module_id}>
                      <div>
                        <strong className={styles.primaryText}>{item.modules?.name ?? item.module_id}</strong>
                        <p className={styles.panelHint}>{item.modules?.code ?? "Module"}{item.modules?.description ? " · " + item.modules.description : ""}</p>
                      </div>
                      <label className={styles.preferenceRow}>
                        <span>{item.is_included ? "Inclus" : "Exclu"}</span>
                        <input type="checkbox" checked={item.is_included} disabled={busyModule === item.module_id || Boolean(item.modules?.is_core)} onChange={() => void toggleModule(item)} aria-label={`Inclure ${item.modules?.name ?? item.module_id}`} />
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {!modulesLoading && !modules.length ? <p className={styles.empty}>Aucun module n&apos;est associé à ce forfait.</p> : null}
            <p className={styles.panelHint} style={{ marginTop: 16 }}>Le catalogue global des modules n&apos;est pas encore exposé par une API de lecture. Cette interface permet de modifier les associations déjà présentes, pas d&apos;ajouter de nouveaux modules.</p>
          </div>
        </section>
      ) : null}
    </div>
  );
}
