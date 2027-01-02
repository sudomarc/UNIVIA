"use client";

import { useMemo, useState, type CSSProperties, type FormEvent } from "react";
import { ActionMenu } from "@/components/ui/ActionMenu";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { Modal } from "@/components/ui/Modal";
import { formatFrDate } from "@/lib/display-labels";
import { useRouter } from "next/navigation";
import StudentCreditPanel from "@/components/schools/StudentCreditPanel";

type Fee = {
  id: string;
  libelle: string;
  annee_scolaire: string;
  montant_gnf: number;
  echeance: string | null;
};
type StudentTarget = {
  id: string;
  name: string;
  code_qr: string;
  classe: string;
  fees: Fee[];
};

export type ExpenseRecord = {
  id: string;
  libelle: string;
  categorie: string | null;
  montant_gnf: number | string;
  date_depense: string;
  note?: string | null;
  corrected_at?: string | null;
  correction_reason?: string | null;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;
};

const CATEGORIES = [
  ["salaires", "Salaires"],
  ["fournitures", "Fournitures"],
  ["entretien", "Entretien"],
  ["transport", "Transport"],
  ["energie", "Énergie"],
  ["loyer", "Loyer"],
  ["autre", "Autre"],
] as const;

const MONEY = (value: number) =>
  new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";

async function readResult<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error ?? "erreur");
  return body as T;
}

function errorLabel(code: string): string {
  const labels: Record<string, string> = {
    permission_finance_requise: "Vous n'avez pas l'autorisation d'effectuer cette opération.",
    recherche_invalide: "Saisis au moins deux caractères valides pour rechercher un élève.",
    motif_requis: "Un motif d'au moins 3 caractères est obligatoire.",
    libelle_requis: "Le libellé doit comporter entre 2 et 120 caractères.",
    libelle_invalide: "Le libellé doit comporter entre 2 et 120 caractères.",
    categorie_invalide: "Sélectionnez une catégorie valide.",
    montant_invalide: "Le montant doit être un entier positif.",
    date_invalide: "Saisis une date valide.",
    note_invalide: "La note ne peut pas dépasser 500 caractères.",
    aucune_modification: "Aucune modification n'a été détectée.",
    depense_annulee: "Cette dépense est déjà annulée et ne peut plus être modifiée.",
    depense_introuvable: "Cette dépense n'existe plus dans cet établissement.",
    correction_impossible: "La correction n'a pas pu être enregistrée.",
    annulation_impossible: "L'annulation n'a pas pu être enregistrée.",
    eleve_ou_frais_invalide: "L'élève et les frais sélectionnés ne correspondent pas à cet établissement.",
    depense_impossible: "La dépense n'a pas pu être enregistrée.",
    reglement_impossible: "Le règlement n'a pas pu être enregistré.",
    verification_dossiers_impossible: "Impossible de vérifier l'élève et les frais.",
    verification_doublon_impossible: "Impossible de vérifier les règlements existants.",
    doublon_confirme: "Une saisie identique existe déjà. Confirme le règlement pour l'enregistrer quand même.",
    trop_de_requetes: "Trop de demandes. Réessaie dans une minute.",
  };
  return labels[code] ?? "Une erreur est survenue. Vérifiez les informations et réessayez.";
}

export default function AccountingWorkspace({
  slug,
  initialExpenses = [],
  expenseTraceabilityAvailable = true,
  studentCreditAvailable = false,
  canManageStudentCredit = false,
}: {
  slug: string;
  initialExpenses?: ExpenseRecord[];
  expenseTraceabilityAvailable?: boolean;
  studentCreditAvailable?: boolean;
  canManageStudentCredit?: boolean;
}) {
  const router = useRouter();
  const apiBase = `/api/schools/${encodeURIComponent(slug)}/accounting`;
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<StudentTarget[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [selectedFeeId, setSelectedFeeId] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const [expenseLabel, setExpenseLabel] = useState("");
  const [expenseCategory, setExpenseCategory] = useState<string>("fournitures");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState("");
  const [expenseNote, setExpenseNote] = useState("");
  const [loading, setLoading] = useState<"lookup" | "payment" | "expense" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showExpense, setShowExpense] = useState(false);
  // Encaissement en feuille (disposition 2, tranche 3) : saisie,
  // confirmation avant d'enregistrer, reçu après. Rien n'est versé
  // sur l'écran Comptabilité, qui garde le registre des dépenses.
  const [showPayment, setShowPayment] = useState(false);
  const [paymentStep, setPaymentStep] = useState<"saisie" | "confirmation" | "recu">("saisie");
  const [lastReceipt, setLastReceipt] = useState<{
    amount: number;
    studentName: string;
    feeLabel: string;
    date: string;
    doublon: boolean;
  } | null>(null);
  const [awaitingDuplicateConfirmation, setAwaitingDuplicateConfirmation] = useState(false);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>(initialExpenses);
  const [showCancelledExpenses, setShowCancelledExpenses] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [editExpenseLabel, setEditExpenseLabel] = useState("");
  const [editExpenseCategory, setEditExpenseCategory] = useState("fournitures");
  const [editExpenseAmount, setEditExpenseAmount] = useState("");
  const [editExpenseDate, setEditExpenseDate] = useState("");
  const [editExpenseNote, setEditExpenseNote] = useState("");
  const [editExpenseReason, setEditExpenseReason] = useState("");
  const [cancellingExpense, setCancellingExpense] = useState<ExpenseRecord | null>(null);
  const [cancelExpenseReason, setCancelExpenseReason] = useState("");
  const [savingExpenseAction, setSavingExpenseAction] = useState(false);

  const selectedStudent = useMemo(
    () => results.find((item) => item.id === selectedStudentId) ?? null,
    [results, selectedStudentId]
  );
  const selectedFee = useMemo(
    () => selectedStudent?.fees.find((item) => item.id === selectedFeeId) ?? null,
    [selectedStudent, selectedFeeId]
  );

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading("lookup");
    setError("");
    setNotice("");
    setSelectedStudentId("");
    setSelectedFeeId("");
    setAwaitingDuplicateConfirmation(false);
    try {
      const result = await readResult<{ results: StudentTarget[] }>(
        await fetch(`${apiBase}/lookup?q=${encodeURIComponent(search)}`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setResults(result.results);
      if (!result.results.length) setNotice("Aucun élève correspondant. Vérifiez le nom ou le matricule.");
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "recherche_invalide"));
    } finally {
      setLoading(null);
    }
  }

  async function recordPayment(confirmDuplicate = false) {
    if (!selectedStudent || !selectedFee) {
      setError("Sélectionnez un élève et ses frais avant d'enregistrer un règlement.");
      return;
    }
    setLoading("payment");
    setError("");
    setNotice("");
    try {
      const result = await readResult<{ doublon: boolean }>(
        await fetch(`${apiBase}/payments`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            student_id: selectedStudent.id,
            fee_id: selectedFee.id,
            montant_gnf: Number(paymentAmount),
            recu_le: paymentDate,
            note: paymentNote,
            confirm_duplicate: confirmDuplicate,
          }),
        })
      );
      setNotice(result.doublon
        ? "Règlement enregistré. Attention : une saisie identique existe déjà pour cet élève et ces frais."
        : "Règlement enregistré.");
      setLastReceipt({
        amount: Number(paymentAmount),
        studentName: selectedStudent.name,
        feeLabel: selectedFee.libelle,
        date: paymentDate,
        doublon: result.doublon,
      });
      setAwaitingDuplicateConfirmation(false);
      setPaymentStep("recu");
      setPaymentAmount("");
      setPaymentNote("");
      router.refresh();
    } catch (cause) {
      // A suspected duplicate is never persisted silently: the accountant has to
      // confirm it explicitly, then the same form is submitted again.
      if (cause instanceof Error && cause.message === "doublon_confirme") {
        setError("Une saisie identique existe déjà pour cet élève et ces frais. Confirme le règlement pour l'enregistrer quand même.");
        setAwaitingDuplicateConfirmation(true);
      } else {
        setError(errorLabel(cause instanceof Error ? cause.message : "reglement_impossible"));
      }
    } finally {
      setLoading(null);
    }
  }

  async function recordExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading("expense");
    setError("");
    setNotice("");
    try {
      const result = await readResult<{ expense: ExpenseRecord }>(await fetch(`${apiBase}/expenses`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          libelle: expenseLabel,
          categorie: expenseCategory,
          montant_gnf: Number(expenseAmount),
          date_depense: expenseDate,
          note: expenseNote,
        }),
      }));
      setExpenses((current) => [result.expense, ...current.filter((item) => item.id !== result.expense.id)]);
      setShowExpense(false);
      setNotice("Dépense enregistrée.");
      setExpenseLabel("");
      setExpenseAmount("");
      setExpenseNote("");
      router.refresh();
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "depense_impossible"));
    } finally {
      setLoading(null);
    }
  }

  function openPaymentSheet() {
    setError("");
    setNotice("");
    setAwaitingDuplicateConfirmation(false);
    setPaymentStep("saisie");
    setLastReceipt(null);
    if (!paymentDate) {
      const now = new Date();
      const pad = (value: number) => String(value).padStart(2, "0");
      setPaymentDate(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
    }
    setShowPayment(true);
  }

  function goToPaymentConfirmation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedStudent || !selectedFee) {
      setError("Sélectionnez un élève et ses frais avant d'enregistrer un règlement.");
      return;
    }
    setError("");
    setPaymentStep("confirmation");
  }

  function resetPaymentForAnother() {
    setSearch("");
    setResults([]);
    setSelectedStudentId("");
    setSelectedFeeId("");
    setPaymentAmount("");
    setPaymentNote("");
    setAwaitingDuplicateConfirmation(false);
    setLastReceipt(null);
    setError("");
    setPaymentStep("saisie");
  }

  function beginExpenseCorrection(expense: ExpenseRecord) {
    setEditingExpense(expense);
    setEditExpenseLabel(expense.libelle);
    setEditExpenseCategory(expense.categorie ?? "autre");
    setEditExpenseAmount(String(expense.montant_gnf));
    setEditExpenseDate(expense.date_depense);
    setEditExpenseNote(expense.note ?? "");
    setEditExpenseReason("");
    setError("");
    setNotice("");
  }

  async function saveExpenseCorrection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingExpense) return;
    if (editExpenseReason.trim().length < 3) {
      setError("Un motif d'au moins 3 caractères est obligatoire pour corriger une dépense.");
      return;
    }
    setSavingExpenseAction(true);
    setError("");
    setNotice("");
    try {
      const result = await readResult<{ expense: ExpenseRecord }>(await fetch(
        `${apiBase}/expenses/${encodeURIComponent(editingExpense.id)}`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            libelle: editExpenseLabel,
            categorie: editExpenseCategory,
            montant_gnf: Number(editExpenseAmount),
            date_depense: editExpenseDate,
            note: editExpenseNote,
            reason: editExpenseReason,
          }),
        }
      ));
      setExpenses((current) => current.map((item) => item.id === result.expense.id ? result.expense : item));
      setEditingExpense(null);
      setNotice("Correction enregistrée. Le motif est conservé dans l'historique.");
      router.refresh();
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "correction_impossible"));
    } finally {
      setSavingExpenseAction(false);
    }
  }

  async function cancelExistingExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cancellingExpense) return;
    if (cancelExpenseReason.trim().length < 3) {
      setError("Un motif d'au moins 3 caractères est obligatoire pour annuler une dépense.");
      return;
    }
    setSavingExpenseAction(true);
    setError("");
    setNotice("");
    try {
      const result = await readResult<{ expense: ExpenseRecord }>(await fetch(
        `${apiBase}/expenses/${encodeURIComponent(cancellingExpense.id)}`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cancel: true, reason: cancelExpenseReason }),
        }
      ));
      setExpenses((current) => current.map((item) => item.id === result.expense.id ? result.expense : item));
      setCancellingExpense(null);
      setCancelExpenseReason("");
      setNotice("Dépense annulée. L'enregistrement et son motif sont conservés.");
      router.refresh();
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "annulation_impossible"));
    } finally {
      setSavingExpenseAction(false);
    }
  }

  const anyModalOpen = showPayment || showExpense || editingExpense !== null || cancellingExpense !== null;
  const modalError = error ? <p role="alert" className={styles.error}>{error}</p> : null;

  return (
    <section className={styles.manager} aria-label="Opérations comptables">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Comptabilité</h2>
          <p className={styles.lead}>Encaisse un règlement ou enregistre une dépense. Le registre reste sous les yeux.</p>
        </div>
        <div className={styles.headerActions}>
          <button type="button" className={styles.buttonSecondary} onClick={() => setShowExpense(true)}>+ Dépense</button>
          <button type="button" className={styles.button} onClick={openPaymentSheet}>+ Encaisser</button>
        </div>
      </div>

      <article className={styles.panel} aria-label="Registre des dépenses">
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Registre des dépenses</h2>
            <p className={styles.panelHint}>
              {expenses.length} dépense{expenses.length > 1 ? "s" : ""} chargée{expenses.length > 1 ? "s" : ""} · {expenseTraceabilityAvailable ? "correction et annulation traçables." : "consultation seule jusqu'au déploiement de la traçabilité."}
            </p>
          </div>
          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.buttonSecondary}
              onClick={() => setShowCancelledExpenses((current) => !current)}
            >
              {showCancelledExpenses ? "Masquer les annulées" : "Afficher les annulées"}
            </button>
          </div>
        </div>
        {!expenseTraceabilityAvailable ? (
          <p className={styles.demoNotice} role="status">
            La migration de traçabilité n&apos;est pas disponible dans cet environnement. La création reste accessible, mais la correction et l&apos;annulation sont désactivées jusqu&apos;à son déploiement autorisé.
          </p>
        ) : null}
        {expenses.filter((expense) => showCancelledExpenses || !expense.cancelled_at).length === 0 ? (
          <div className={styles.empty}>
            {showCancelledExpenses ? "Aucune dépense enregistrée." : "Aucune dépense active. Utilisez « Nouvelle dépense » pour enregistrer une sortie."}
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr><th>Dépense</th><th>Date</th><th>Montant</th><th>État</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {expenses
                  .filter((expense) => showCancelledExpenses || !expense.cancelled_at)
                  .map((expense, index) => (
                    <tr key={expense.id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                      <td>
                        <strong>{expense.libelle}</strong>
                        <div className={styles.listMeta}>{CATEGORIES.find(([value]) => value === expense.categorie)?.[1] ?? expense.categorie ?? "Autre"}</div>
                        {expense.corrected_at && expense.correction_reason ? (
                          <div className={styles.listMeta}>Correction : {expense.correction_reason}</div>
                        ) : null}
                        {expense.cancelled_at && expense.cancellation_reason ? (
                          <div className={styles.listMeta}>Annulation : {expense.cancellation_reason}</div>
                        ) : null}
                      </td>
                      <td>{formatFrDate(expense.date_depense)}</td>
                      <td className={styles.money}>{MONEY(Number(expense.montant_gnf ?? 0))}</td>
                      <td>
                        {expense.cancelled_at
                          ? <span className={styles.statusDanger}>Annulée</span>
                          : expense.corrected_at
                            ? <span className={styles.statusWarning}>Corrigée</span>
                            : <span className={styles.statusSuccess}>Active</span>}
                      </td>
                      <td>
                        {expenseTraceabilityAvailable && !expense.cancelled_at ? (
                          <ActionMenu
                            label={`Actions pour ${expense.libelle}`}
                            items={[
                              { label: "Corriger", onSelect: () => beginExpenseCorrection(expense) },
                              { label: "Annuler la dépense", danger: true, onSelect: () => { setCancellingExpense(expense); setCancelExpenseReason(""); setError(""); } },
                            ]}
                          />
                        ) : (
                          <span className={styles.muted}>{expense.cancelled_at ? "Archivée" : "Actions indisponibles"}</span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </article>


      <Modal
        isOpen={showPayment}
        onClose={() => { if (loading !== "payment") setShowPayment(false); }}
        title="Encaisser un règlement"
        description={
          paymentStep === "saisie"
            ? "Cherche l'élève, choisis ses frais, saisis le montant reçu."
            : paymentStep === "confirmation"
              ? "Vérifie avant d'enregistrer. Rien n'est encore encaissé."
              : "Règlement enregistré."
        }
        size="md"
        closeOnEscape={loading !== "payment"}
        closeOnOverlayClick={loading !== "payment"}
      >
        {paymentStep === "saisie" ? (
          <div className={styles.manager}>
            <p className={styles.stepHint}>Étape 1 sur 2 · Saisie</p>
            {modalError}
            <form onSubmit={lookup} className={styles.toolbar}>
              <label className={styles.searchBar}>
                <input className={styles.input} minLength={2} maxLength={80} required value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher un étudiant…" aria-label="Nom ou matricule de l'étudiant" />
              </label>
              <button className={styles.buttonSecondary} type="submit" disabled={loading !== null}>
                {loading === "lookup" ? "Recherche…" : "Rechercher"}
              </button>
            </form>
            {notice && !results.length ? <p role="status" className={styles.hint}>{notice}</p> : null}
            {loading === "lookup" ? (
              <div className={styles.skeletonList} role="status" aria-label="Recherche d'élèves">
                <div className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /></div>
                <div className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLineShort} /></div>
              </div>
            ) : null}
            {results.length ? (
              <div className="u-cascade" role="group" aria-label="Étudiants trouvés">
                {results.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={selectedStudentId === item.id}
                    className={selectedStudentId === item.id ? styles.selectedRow : styles.listRowButton}
                    style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}
                    onClick={() => {
                      setSelectedStudentId(item.id);
                      setSelectedFeeId(item.fees[0]?.id ?? "");
                      setAwaitingDuplicateConfirmation(false);
                    }}
                  >
                    <span>
                      <span className={styles.listTitle}>{item.name}</span>
                      <small>{item.classe} · {item.code_qr}</small>
                    </span>
                    {selectedStudentId === item.id ? <span aria-hidden="true">✓</span> : null}
                  </button>
                ))}
              </div>
            ) : null}
            {selectedStudent ? (
              <form onSubmit={goToPaymentConfirmation} className={styles.manager}>
                <label className={styles.field}>Frais à régler
                  <select className={styles.select} required value={selectedFeeId} onChange={(event) => { setSelectedFeeId(event.target.value); setAwaitingDuplicateConfirmation(false); }}>
                    <option value="">Choisir des frais</option>
                    {selectedStudent.fees.map((fee) => <option key={fee.id} value={fee.id}>{fee.libelle} · {fee.annee_scolaire} · {MONEY(fee.montant_gnf)}</option>)}
                  </select>
                </label>
                {!selectedStudent.fees.length ? <p className={styles.error}>Aucun frais n&apos;est défini pour la classe de cet étudiant.</p> : null}
                <label className={styles.field}>Montant reçu (GNF)
                  <input className={styles.input} required type="number" min={1} max={2147483647} step={1} value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} />
                </label>
                <label className={styles.field}>Date du règlement
                  <input className={styles.input} required type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} />
                </label>
                <label className={styles.field}>Note / référence du reçu (facultatif)
                  <input className={styles.input} maxLength={500} value={paymentNote} onChange={(event) => setPaymentNote(event.target.value)} />
                </label>
                <button className={styles.button} type="submit" disabled={!selectedStudent.fees.length}>
                  Vérifier avant d&apos;encaisser
                </button>
              </form>
            ) : null}
            {selectedStudent && studentCreditAvailable ? (
              <StudentCreditPanel
                key={selectedStudent.id}
                slug={slug}
                studentId={selectedStudent.id}
                studentName={selectedStudent.name}
                canManage={canManageStudentCredit}
              />
            ) : null}
          </div>
        ) : null}

        {paymentStep === "confirmation" && selectedStudent && selectedFee ? (
          <div className={styles.manager}>
            <p className={styles.stepHint}>Étape 2 sur 2 · Confirmation</p>
            {modalError}
            <dl className={styles.summaryList}>
              <div className={styles.summaryRow}><dt>Élève</dt><dd>{selectedStudent.name} · {selectedStudent.classe}</dd></div>
              <div className={styles.summaryRow}><dt>Frais</dt><dd>{selectedFee.libelle} · {selectedFee.annee_scolaire}</dd></div>
              <div className={styles.summaryRow}><dt>Total des frais</dt><dd>{MONEY(selectedFee.montant_gnf)}</dd></div>
              <div className={styles.summaryRow}><dt>Date du règlement</dt><dd>{formatFrDate(paymentDate)}</dd></div>
              {paymentNote.trim() ? <div className={styles.summaryRow}><dt>Note / reçu</dt><dd>{paymentNote.trim()}</dd></div> : null}
              <div className={`${styles.summaryRow} ${styles.summaryRowTotal}`}><dt>Montant reçu</dt><dd>{MONEY(Number(paymentAmount) || 0)}</dd></div>
            </dl>
            {awaitingDuplicateConfirmation ? (
              <p className={styles.hint} role="alert">Une saisie identique existe déjà pour cet élève et ces frais. Le bouton ci-dessous enregistre ce second règlement après confirmation explicite.</p>
            ) : null}
            <div className={styles.actions}>
              <button type="button" className={styles.buttonSecondary} disabled={loading === "payment"} onClick={() => { setError(""); setPaymentStep("saisie"); }}>Retour</button>
              <button type="button" className={styles.button} disabled={loading === "payment"} onClick={() => void recordPayment(awaitingDuplicateConfirmation)}>
                {loading === "payment"
                  ? "Enregistrement…"
                  : awaitingDuplicateConfirmation
                    ? "Confirmer le règlement malgré le doublon"
                    : "Enregistrer le règlement"}
              </button>
            </div>
          </div>
        ) : null}

        {paymentStep === "recu" && lastReceipt ? (
          <div className={styles.manager}>
            <div className={styles.receipt} role="status">
              <span className={styles.successRing} aria-hidden="true">✓</span>
              <p className={styles.receiptAmount}>{MONEY(lastReceipt.amount)}</p>
              <p className={styles.receiptMeta}>
                {lastReceipt.studentName} · {lastReceipt.feeLabel} · {formatFrDate(lastReceipt.date)}
              </p>
              {lastReceipt.doublon ? (
                <p className={styles.hint}>Attention : une saisie identique existait déjà pour cet élève et ces frais.</p>
              ) : null}
            </div>
            <div className={styles.actions}>
              <button type="button" className={styles.buttonSecondary} onClick={resetPaymentForAnother}>Encaisser un autre</button>
              <button type="button" className={styles.button} onClick={() => setShowPayment(false)}>Terminer</button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        isOpen={editingExpense !== null}
        onClose={() => { if (!savingExpenseAction) setEditingExpense(null); }}
        title="Corriger une dépense"
        description="Le motif de correction est obligatoire et sera conservé dans l'historique."
        size="md"
        closeOnEscape={!savingExpenseAction}
        closeOnOverlayClick={!savingExpenseAction}
      >
        <form onSubmit={saveExpenseCorrection} className={styles.manager}>
          {modalError}
          <label className={styles.field}>Libellé
            <input className={styles.input} required minLength={2} maxLength={120} value={editExpenseLabel} onChange={(event) => setEditExpenseLabel(event.target.value)} disabled={savingExpenseAction} />
          </label>
          <label className={styles.field}>Catégorie
            <select className={styles.select} value={editExpenseCategory} onChange={(event) => setEditExpenseCategory(event.target.value)} disabled={savingExpenseAction}>
              {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className={styles.field}>Montant (GNF)
            <input className={styles.input} required type="number" min={1} max={2147483647} step={1} value={editExpenseAmount} onChange={(event) => setEditExpenseAmount(event.target.value)} disabled={savingExpenseAction} />
          </label>
          <label className={styles.field}>Date de la dépense
            <input className={styles.input} required type="date" value={editExpenseDate} onChange={(event) => setEditExpenseDate(event.target.value)} disabled={savingExpenseAction} />
          </label>
          <label className={styles.field}>Note (facultatif)
            <input className={styles.input} maxLength={500} value={editExpenseNote} onChange={(event) => setEditExpenseNote(event.target.value)} disabled={savingExpenseAction} />
          </label>
          <label className={styles.field}>Motif de correction
            <textarea className={styles.input} required minLength={3} maxLength={500} value={editExpenseReason} onChange={(event) => setEditExpenseReason(event.target.value)} disabled={savingExpenseAction} rows={3} />
          </label>
          <div className={styles.actions}>
            <button type="button" className={styles.buttonSecondary} onClick={() => setEditingExpense(null)} disabled={savingExpenseAction}>Annuler</button>
            <button className={styles.button} type="submit" disabled={savingExpenseAction}>
              {savingExpenseAction ? "Enregistrement…" : "Enregistrer la correction"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={cancellingExpense !== null}
        onClose={() => { if (!savingExpenseAction) setCancellingExpense(null); }}
        title="Annuler une dépense"
        description="La dépense ne sera pas supprimée. Son annulation et son motif resteront visibles dans l'historique."
        size="md"
        closeOnEscape={!savingExpenseAction}
        closeOnOverlayClick={!savingExpenseAction}
      >
        <form onSubmit={cancelExistingExpense} className={styles.manager}>
          {modalError}
          {cancellingExpense ? (
            <p className={styles.panelHint}>
              {cancellingExpense.libelle} · {MONEY(Number(cancellingExpense.montant_gnf ?? 0))}
            </p>
          ) : null}
          {/* eslint-disable-next-line react/no-unescaped-entities */}
          <label className={styles.field}>Motif d'annulation
            <textarea className={styles.input} required minLength={3} maxLength={500} value={cancelExpenseReason} onChange={(event) => setCancelExpenseReason(event.target.value)} disabled={savingExpenseAction} rows={3} />
          </label>
          <div className={styles.actions}>
            <button type="button" className={styles.buttonSecondary} onClick={() => setCancellingExpense(null)} disabled={savingExpenseAction}>Conserver la dépense</button>
            <button className={styles.buttonDanger} type="submit" disabled={savingExpenseAction}>
              {savingExpenseAction ? "Annulation…" : "Confirmer l'annulation"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={showExpense} onClose={() => setShowExpense(false)} title="Nouvelle dépense" size="md">
          <form onSubmit={recordExpense} className={styles.manager}>
            {modalError}
            <label className={styles.field}>Libellé
              <input className={styles.input} required minLength={2} maxLength={120} value={expenseLabel} onChange={(event) => setExpenseLabel(event.target.value)} />
            </label>
            <label className={styles.field}>Catégorie
              <select className={styles.select} value={expenseCategory} onChange={(event) => setExpenseCategory(event.target.value)}>
                {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className={styles.field}>Montant (GNF)
              <input className={styles.input} required type="number" min={1} max={2147483647} step={1} value={expenseAmount} onChange={(event) => setExpenseAmount(event.target.value)} />
            </label>
            <label className={styles.field}>Date de la dépense
              <input className={styles.input} required type="date" value={expenseDate} onChange={(event) => setExpenseDate(event.target.value)} />
            </label>
            <label className={styles.field}>Note (facultatif)
              <input className={styles.input} maxLength={500} value={expenseNote} onChange={(event) => setExpenseNote(event.target.value)} />
            </label>
            <div className={styles.actions}>
              <button type="button" className={styles.buttonSecondary} onClick={() => setShowExpense(false)}>Annuler</button>
              <button className={styles.button} type="submit" disabled={loading !== null}>
                {loading === "expense" ? "Enregistrement…" : "Enregistrer"}
              </button>
            </div>
          </form>
      </Modal>
      {error && !anyModalOpen ? <p role="alert" className={styles.error}>{error}</p> : null}
      {notice ? <p role="status" className={styles.success}>{notice}</p> : null}
    </section>
  );
}
