"use client";

import { useMemo, useState, type FormEvent } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { Modal } from "@/components/ui/Modal";
import { useRouter } from "next/navigation";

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
    permission_finance_requise: "Tu n'as pas l'autorisation d'effectuer cette opération.",
    recherche_invalide: "Saisis au moins deux caractères valides pour rechercher un élève.",
    eleve_ou_frais_invalide: "L'élève et les frais sélectionnés ne correspondent pas à cet établissement.",
    depense_impossible: "La dépense n'a pas pu être enregistrée.",
    reglement_impossible: "Le règlement n'a pas pu être enregistré.",
    verification_dossiers_impossible: "Impossible de vérifier l'élève et les frais.",
    verification_doublon_impossible: "Impossible de vérifier les règlements existants.",
    doublon_confirme: "Une saisie identique existe déjà. Confirme le règlement pour l'enregistrer quand même.",
    trop_de_requetes: "Trop de demandes. Réessaie dans une minute.",
  };
  return labels[code] ?? "Une erreur est survenue. Vérifie les informations et réessaie.";
}

export default function AccountingWorkspace({ slug }: { slug: string }) {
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
  const [awaitingDuplicateConfirmation, setAwaitingDuplicateConfirmation] = useState(false);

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
      if (!result.results.length) setNotice("Aucun élève correspondant. Vérifie le nom ou le matricule.");
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "recherche_invalide"));
    } finally {
      setLoading(null);
    }
  }

  async function recordPayment(event: FormEvent<HTMLFormElement>, confirmDuplicate = false) {
    event.preventDefault();
    if (!selectedStudent || !selectedFee) {
      setError("Sélectionne un élève et ses frais avant d'enregistrer un règlement.");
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
      await readResult(await fetch(`${apiBase}/expenses`, {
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

  return (
    <section className={styles.manager} aria-label="Opérations comptables">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Comptabilité</h2>
        </div>
        <div className={styles.headerActions}><button type="button" className={styles.buttonSecondary} onClick={() => setShowExpense(true)}>Nouvelle dépense</button></div>
      </div>
      <div className={styles.financialGrid}>
        <article className={styles.panel}>
          <div className={styles.panelHeader}><h2 className={styles.panelTitle}>Règlement</h2></div>
          <div className={styles.panelBody}>
          <form onSubmit={lookup} className={styles.manager}>
            <label className={styles.searchBar}>
              <input className={styles.input} minLength={2} maxLength={80} required value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher un étudiant…" aria-label="Nom ou matricule de l'étudiant" />
            </label>
            <div className={styles.actions}>
              <button className={styles.button} type="submit" disabled={loading !== null}>
                {loading === "lookup" ? "Recherche…" : "Rechercher"}
              </button>
            </div>
          </form>
          {results.length ? (
            <div className={styles.manager} >
              <label className={styles.field}>Étudiant trouvé
                <select className={styles.select} value={selectedStudentId} onChange={(event) => {
                  const next = results.find((item) => item.id === event.target.value);
                  setSelectedStudentId(event.target.value);
                  setSelectedFeeId(next?.fees[0]?.id ?? "");
                }}>
                  <option value="">Choisir un étudiant</option>
                  {results.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.classe} · {item.code_qr}</option>)}
                </select>
              </label>
            </div>
          ) : null}
          {selectedStudent ? (
            <form onSubmit={(event) => void recordPayment(event, awaitingDuplicateConfirmation)} className={styles.manager} >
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
              <button className={styles.button} type="submit" disabled={loading !== null || !selectedStudent.fees.length}>
                {loading === "payment"
                  ? "Enregistrement…"
                  : awaitingDuplicateConfirmation
                    ? "Confirmer le règlement malgré le doublon"
                    : "Enregistrer le règlement"}
              </button>
              {awaitingDuplicateConfirmation ? (
                <p className={styles.hint}>Une saisie identique existe déjà. Le bouton enregistre maintenant ce second règlement après confirmation explicite.</p>
              ) : null}
            </form>
          ) : null}
          </div>
        </article>
      </div>
      <Modal isOpen={showExpense} onClose={() => setShowExpense(false)} title="Nouvelle dépense" size="md">
          <form onSubmit={recordExpense} className={styles.manager}>
            <label className={styles.field}>Libellé
              <input className={styles.input} required minLength={2} maxLength={160} value={expenseLabel} onChange={(event) => setExpenseLabel(event.target.value)} />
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
      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      {notice ? <p role="status" className={styles.success}>{notice}</p> : null}
    </section>
  );
}
