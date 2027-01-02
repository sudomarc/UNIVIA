"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { CountUp, Toast } from "@/components/ui/motion";
import {
  ACTION_REQUEST_CATALOG,
  isActionRequestType,
  type ActionDecision,
  type ActionRequestStatus,
  type ActionRequestType,
  type ActorRole,
} from "@/lib/action-requests";
import {
  ageLabel,
  planBulkDecision,
  sortWorkQueue,
  summarizeBulkResults,
  type BulkResultLine,
} from "@/lib/work-queue";

/**
 * File de travail « Aujourd'hui » (#533, #588, #589) : demandes du
 * rôle traitant triées par urgence puis ancienneté, décision en un tap
 * depuis l'accueil (approuver / prendre en charge / refuser motivé /
 * terminer), sélection multiple + action de masse avec confirmation
 * claire et résultat ligne par ligne, mes demandes, création routée.
 * Passe par l'API tenant /action-requests, qui revérifie tenant, rôle
 * et transitions ligne par ligne. Étudiant/parent : lecture seule,
 * aucune sélection ni décision.
 */

type ActionRequest = {
  id: string;
  type: string;
  status: ActionRequestStatus;
  requester_role: string;
  handler_role: string;
  title: string;
  details: string;
  amount_gnf: number | null;
  decision_reason: string | null;
  created_at: string;
};

const STATUS_LABEL: Record<ActionRequestStatus, string> = {
  pending: "En attente",
  in_review: "En cours",
  approved: "Approuvée",
  rejected: "Refusée",
  completed: "Terminée",
  cancelled: "Annulée",
};

const ROLE_LABEL: Record<string, string> = {
  director: "Direction",
  admin: "Administration",
  registrar: "Scolarité",
  accountant: "Comptabilité",
  teacher: "Enseignant",
  admissions: "Admissions",
  attendance_agent: "Agent de pointage",
  student: "Étudiant",
  guardian: "Parent",
  candidate: "Candidat",
};

function money(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
}

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(body.error ?? "erreur");
  return body as T;
}

export default function ActionInbox({
  slug,
  actorRole,
  onChanged,
}: {
  slug: string;
  actorRole: ActorRole;
  /** Notifié après une décision/création (rafraîchir les indicateurs). */
  onChanged?: () => void;
}) {
  const base = `/api/schools/${encodeURIComponent(slug)}/action-requests`;
  const [inbox, setInbox] = useState<ActionRequest[]>([]);
  const [mine, setMine] = useState<ActionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<ActionRequest | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [createType, setCreateType] = useState<ActionRequestType | "">("");
  const [createTitle, setCreateTitle] = useState("");
  const [createDetails, setCreateDetails] = useState("");
  const [createAmount, setCreateAmount] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkConfirm, setBulkConfirm] = useState<ActionDecision | null>(null);
  const [bulkReason, setBulkReason] = useState("");
  const [bulkResults, setBulkResults] = useState<BulkResultLine[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [nowMs, setNowMs] = useState(0);
  const readOnly = actorRole === "student" || actorRole === "guardian";

  const creatableTypes = useMemo(
    () =>
      (Object.entries(ACTION_REQUEST_CATALOG) as [ActionRequestType, (typeof ACTION_REQUEST_CATALOG)[ActionRequestType]][])
        .filter(([, rule]) => !rule.dormant && actorRole !== "student" && actorRole !== "guardian" && rule.requesters.includes(actorRole))
        .map(([type]) => type),
    [actorRole]
  );

  const load = useCallback(async () => {
    try {
      const result = await readJson<{ inbox: ActionRequest[]; mine: ActionRequest[] }>(
        await fetch(base, { credentials: "same-origin", cache: "no-store" })
      );
      const now = Date.now();
      setNowMs(now);
      const sorted = sortWorkQueue(result.inbox ?? [], now);
      setInbox(sorted);
      setMine(result.mine ?? []);
      setSelected((current) => new Set([...current].filter((id) => sorted.some((r) => r.id === id))));
      setError("");
    } catch {
      setError("Boîte d'actions indisponible pour le moment.");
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

  async function decide(request: ActionRequest, decision: string, reason?: string) {
    if (busyId) return;
    setBusyId(request.id);
    setError("");
    setNotice("");
    try {
      await readJson(
        await fetch(base, {
          method: "PATCH",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ request_id: request.id, decision, reason: reason ?? null }),
        })
      );
      setNotice(
        decision === "approved"
          ? `Approuvée : ${request.title}`
          : decision === "rejected"
            ? `Refusée : ${request.title}`
            : `Mise à jour : ${request.title}`
      );
      setRejecting(null);
      setRejectReason("");
      await load();
      onChanged?.();
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : "erreur";
      setError(
        code === "motif_refus_requis"
          ? "Le refus exige un motif."
          : code === "decision_reservee_au_role_traitant"
            ? "Seul le rôle traitant peut décider cette demande."
            : "La décision n'a pas pu être enregistrée."
      );
    } finally {
      setBusyId(null);
    }
  }

  const bulkPlan = bulkConfirm
    ? planBulkDecision({
        items: inbox,
        selectedIds: [...selected],
        decision: bulkConfirm,
        reason: bulkReason,
        actorRole,
      })
    : null;

  async function runBulk() {
    if (!bulkConfirm || !bulkPlan || bulkBusy || bulkPlan.eligible.length === 0) return;
    setBulkBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await readJson<{ results: BulkResultLine[] }>(
        await fetch(base, {
          method: "PATCH",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            request_ids: bulkPlan.eligible.map((item) => item.id),
            decision: bulkConfirm,
            reason: bulkConfirm === "rejected" ? bulkReason.trim() : null,
          }),
        })
      );
      const lines = result.results ?? [];
      setBulkResults(lines);
      setNotice(summarizeBulkResults(lines).label);
      setBulkConfirm(null);
      setBulkReason("");
      setSelected(new Set());
      await load();
      onChanged?.();
    } catch {
      setError("L'action groupée n'a pas pu être envoyée. Aucune ligne n'est présentée comme traitée.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!createType || busyId) return;
    setBusyId("create");
    setError("");
    setNotice("");
    try {
      const rule = ACTION_REQUEST_CATALOG[createType];
      await readJson(
        await fetch(base, {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: createType,
            title: createTitle.trim(),
            details: createDetails.trim(),
            amount_gnf: rule.amountExpected ? Number(createAmount) : null,
            idempotency_key: `inbox-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
          }),
        })
      );
      setNotice(`Demande envoyée à ${ROLE_LABEL[rule.handler] ?? rule.handler} : ${createTitle.trim()}`);
      setShowCreate(false);
      setCreateType("");
      setCreateTitle("");
      setCreateDetails("");
      setCreateAmount("");
      await load();
      onChanged?.();
    } catch {
      setError("La demande n'a pas pu être envoyée. Vérifiez le titre, les détails et le montant.");
    } finally {
      setBusyId(null);
    }
  }

  const labelOf = (request: ActionRequest) =>
    isActionRequestType(request.type)
      ? ACTION_REQUEST_CATALOG[request.type].label
      : "Demande";

  const renderRequest = (request: ActionRequest, decidable: boolean, index = 0) => (
    <li
      key={request.id}
      className={styles.listRow}
      style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}
    >
      {decidable && !readOnly ? (
        <input
          type="checkbox"
          className={styles.queueCheck}
          aria-label={`Sélectionner ${request.title}`}
          checked={selected.has(request.id)}
          onChange={(event) =>
            setSelected((current) => {
              const next = new Set(current);
              if (event.target.checked) next.add(request.id);
              else next.delete(request.id);
              return next;
            })
          }
        />
      ) : null}
      <div className={styles.listMain}>
        <span className={styles.listTitle}>{request.title}</span>
        <span className={styles.listMeta}>
          {labelOf(request)} · de {ROLE_LABEL[request.requester_role] ?? request.requester_role}
          {request.amount_gnf ? ` · ${money(request.amount_gnf)}` : ""} ·{" "}
          {STATUS_LABEL[request.status]}
          {request.decision_reason ? ` — ${request.decision_reason}` : ""}
        </span>
        <span>
          <span className={nowMs - Date.parse(request.created_at) > 48 * 3_600_000 ? `${styles.agePill} ${styles.agePillOld}` : styles.agePill}>
            {ageLabel(request.created_at, nowMs || Date.parse(request.created_at))}
          </span>
        </span>
        <span className={styles.listMeta}>{request.details}</span>
      </div>
      {decidable ? (
        <ActionMenu
          label={`Actions pour ${request.title}`}
          items={[
            ...(request.status === "pending"
              ? [
                  { label: "Approuver", disabled: busyId !== null, onSelect: () => void decide(request, "approved") },
                  { label: "Prendre en charge", disabled: busyId !== null, onSelect: () => void decide(request, "in_review") },
                  { label: "Refuser…", danger: true, disabled: busyId !== null, onSelect: () => setRejecting(request) },
                ]
              : [
                  { label: "Approuver", disabled: busyId !== null, onSelect: () => void decide(request, "approved") },
                  { label: "Terminer", disabled: busyId !== null, onSelect: () => void decide(request, "completed") },
                  { label: "Refuser…", danger: true, disabled: busyId !== null, onSelect: () => setRejecting(request) },
                ]),
          ]}
        />
      ) : request.status === "pending" && actorRole !== "student" && actorRole !== "guardian" ? (
        <ActionMenu
          label={`Actions pour ${request.title}`}
          items={[
            { label: "Annuler ma demande", danger: true, disabled: busyId !== null, onSelect: () => void decide(request, "cancelled") },
          ]}
        />
      ) : null}
    </li>
  );

  return (
    <section className={styles.panel} aria-label="Boîte d'actions" id="a-traiter">
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>À traiter</h2>
          <p className={styles.panelHint}>
            {inbox.length === 0 ? (
              "Rien ne vous attend."
            ) : (
              <>
                <CountUp value={inbox.length} /> demande{inbox.length > 1 ? "s" : ""} en
                attente de votre décision, triées par urgence puis ancienneté.
              </>
            )}
          </p>
        </div>
        {creatableTypes.length > 0 ? (
          <button type="button" className={styles.button} onClick={() => setShowCreate(true)}>
            + Nouvelle demande
          </button>
        ) : null}
      </div>
      <div className={styles.panelBody}>
        {error ? (
          <p role="alert" className={styles.error}>
            {error}{" "}
            <button type="button" className={styles.inlineLink} onClick={() => void load()}>
              Réessayer
            </button>
          </p>
        ) : null}
        {notice ? <Toast className={styles.success}>{notice}</Toast> : null}
        {bulkResults.some((line) => !line.ok) ? (
          <div className={styles.bulkResults} role="status">
            {bulkResults.filter((line) => !line.ok).map((line) => (
              <span key={line.id}>Refusée : {inbox.find((r) => r.id === line.id)?.title ?? line.id} — {line.error ?? "erreur"}</span>
            ))}
          </div>
        ) : null}
        {loading ? (
          <div className={styles.skeletonList} aria-label="Chargement des demandes" role="status">
            {[0, 1, 2].map((row) => (
              <div key={row} className={styles.skeletonRow} aria-hidden="true">
                <span className={styles.skeletonAvatar} />
                <span className={styles.skeletonLine} />
                <span className={styles.skeletonLineShort} />
              </div>
            ))}
          </div>
        ) : inbox.length === 0 ? (
          <EmptyState title="Rien ne vous attend" description="Aucune demande n'attend votre décision." />
        ) : (
          <>
            {!readOnly ? (
              <div className={styles.bulkBar}>
                <label>
                  <input
                    type="checkbox"
                    className={styles.queueCheck}
                    aria-label="Tout sélectionner"
                    checked={selected.size === inbox.length && inbox.length > 0}
                    onChange={(event) =>
                      setSelected(event.target.checked ? new Set(inbox.map((r) => r.id)) : new Set())
                    }
                  />{" "}
                  Tout
                </label>
                <span className={styles.bulkCount}>{selected.size} sélectionnée{selected.size > 1 ? "s" : ""}</span>
                <button type="button" className={styles.button} disabled={selected.size === 0 || bulkBusy} onClick={() => setBulkConfirm("approved")}>
                  Approuver la sélection
                </button>
                <button type="button" className={styles.buttonSecondary} disabled={selected.size === 0 || bulkBusy} onClick={() => setBulkConfirm("in_review")}>
                  Prendre en charge
                </button>
                <button type="button" className={styles.buttonDanger} disabled={selected.size === 0 || bulkBusy} onClick={() => setBulkConfirm("rejected")}>
                  Refuser…
                </button>
              </div>
            ) : null}
            <ul className={`${styles.panelList} u-cascade`}>{inbox.map((request, index) => renderRequest(request, true, index))}</ul>
          </>
        )}
        {mine.length > 0 ? (
          <>
            <h3 className={styles.panelTitle}>Mes demandes</h3>
            <ul className={styles.panelList}>{mine.map((request) => renderRequest(request, false))}</ul>
          </>
        ) : null}
      </div>

      <Modal
        isOpen={rejecting !== null}
        onClose={() => setRejecting(null)}
        title="Refuser la demande"
        description={rejecting?.title}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (rejecting) void decide(rejecting, "rejected", rejectReason.trim());
          }}
        >
          <label className={styles.field}>
            <span>Motif du refus</span>
            <textarea
              className={styles.textarea}
              value={rejectReason}
              onChange={(event) => setRejectReason(event.target.value)}
              required
              minLength={3}
              rows={3}
            />
          </label>
          <div className={styles.actions}>
            <button type="button" className={styles.buttonSecondary} onClick={() => setRejecting(null)}>
              Annuler
            </button>
            <button type="submit" className={styles.buttonDanger} disabled={busyId !== null}>
              Refuser
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={bulkConfirm !== null}
        onClose={() => setBulkConfirm(null)}
        title={
          bulkConfirm === "approved"
            ? "Approuver en masse ?"
            : bulkConfirm === "rejected"
              ? "Refuser en masse ?"
              : "Prendre en charge en masse ?"
        }
        description="Confirmation claire avant exécution : rien n'est envoyé tant que vous ne confirmez pas."
      >
        {bulkPlan ? (
          <div>
            <p className={styles.panelHint}>
              {bulkPlan.eligible.length} demande{bulkPlan.eligible.length > 1 ? "s" : ""} seront traitées
              {bulkPlan.totalAmountGnf > 0 ? `, total ${money(bulkPlan.totalAmountGnf)}` : ""}.
              {bulkPlan.excluded.length > 0
                ? ` ${bulkPlan.excluded.length} exclue(s) : ${bulkPlan.excluded.map((e) => `${e.item.title} (${e.reason})`).join(" ; ")}`
                : ""}
            </p>
            <ul className={styles.panelList}>
              {bulkPlan.eligible.map((item) => (
                <li key={item.id} className={styles.listRow}>
                  <span className={styles.listTitle}>{item.title}</span>
                  {item.amount_gnf ? <span className={styles.listMeta}>{money(item.amount_gnf)}</span> : null}
                </li>
              ))}
            </ul>
            {bulkConfirm === "rejected" ? (
              <label className={styles.field}>
                <span>Motif du refus (commun, obligatoire)</span>
                <textarea className={styles.textarea} value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} required minLength={3} rows={3} />
              </label>
            ) : null}
            <div className={styles.actions}>
              <button type="button" className={styles.buttonSecondary} onClick={() => setBulkConfirm(null)}>Annuler</button>
              <button
                type="button"
                className={bulkConfirm === "rejected" ? styles.buttonDanger : styles.button}
                disabled={bulkBusy || bulkPlan.eligible.length === 0 || (bulkConfirm === "rejected" && bulkReason.trim().length < 3)}
                onClick={() => void runBulk()}
              >
                {bulkBusy ? "Traitement…" : `Confirmer (${bulkPlan.eligible.length})`}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        isOpen={showCreate}
        onClose={() => setShowCreate(false)}
        title="Nouvelle demande"
        description="Elle part dans la boîte d'actions du rôle traitant."
      >
        <form onSubmit={create}>
          <label className={styles.field}>
            <span>Type de demande</span>
            <select
              className={styles.input}
              value={createType}
              onChange={(event) => setCreateType(event.target.value as ActionRequestType)}
              required
            >
              <option value="">Choisir…</option>
              {creatableTypes.map((type) => (
                <option key={type} value={type}>
                  {ACTION_REQUEST_CATALOG[type].label} → {ROLE_LABEL[ACTION_REQUEST_CATALOG[type].handler]}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span>Titre</span>
            <input
              className={styles.input}
              value={createTitle}
              onChange={(event) => setCreateTitle(event.target.value)}
              required
              minLength={3}
              maxLength={160}
            />
          </label>
          <label className={styles.field}>
            <span>Détails</span>
            <textarea
              className={styles.textarea}
              value={createDetails}
              onChange={(event) => setCreateDetails(event.target.value)}
              required
              minLength={3}
              rows={3}
            />
          </label>
          {createType && ACTION_REQUEST_CATALOG[createType].amountExpected ? (
            <label className={styles.field}>
              <span>Montant (GNF)</span>
              <input
                className={styles.input}
                type="number"
                min={1}
                value={createAmount}
                onChange={(event) => setCreateAmount(event.target.value)}
                required
              />
            </label>
          ) : null}
          <div className={styles.actions}>
            <button type="button" className={styles.buttonSecondary} onClick={() => setShowCreate(false)}>
              Annuler
            </button>
            <button type="submit" className={styles.button} disabled={busyId !== null}>
              Envoyer
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
