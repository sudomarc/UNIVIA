"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { formatGnf } from "@/lib/scolarite";
import { CATEGORIES_DEPENSE, CATEGORIE_DEPENSE_LABEL } from "@/lib/comptabilite";
import styles from "./Dashboard.module.css";
import { Modal } from "@/components/ui/Modal";
import { formatFrDate } from "@/lib/display-labels";

type ClassOption = { id: string; nom: string };
type StudentOption = { id: string; nom: string; classe_id: string };
type Fee = {
  id: string;
  classe_id: string;
  libelle: string;
  annee_scolaire: string;
  montant_gnf: number;
  echeance: string | null;
};
type Payment = {
  id: string;
  student_id: string;
  fee_id: string;
  montant_gnf: number;
  recu_le: string;
  note: string | null;
};

async function readError(response: Response): Promise<string> {
  const body = await response.json().catch(() => null) as { error?: string } | null;
  return body?.error ?? "Une erreur est survenue.";
}

export function ScolariteWorkspace({
  classes,
  students,
  selectedClassId,
  schoolYear,
  onSchoolYearChange,
  onChanged,
}: {
  classes: ClassOption[];
  students: StudentOption[];
  selectedClassId: string;
  schoolYear: string;
  onSchoolYearChange: (year: string) => void;
  onChanged: () => void;
}) {
  const [fees, setFees] = useState<Fee[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [studentId, setStudentId] = useState("");
  const [feeId, setFeeId] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [feeClassId, setFeeClassId] = useState(selectedClassId);
  const [feeLabel, setFeeLabel] = useState("Frais de scolarité");
  const [feeAmount, setFeeAmount] = useState("");
  const [feeDueDate, setFeeDueDate] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(() => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Conakry" }));
  const [paymentNote, setPaymentNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [submittingFee, setSubmittingFee] = useState(false);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [feeMessage, setFeeMessage] = useState("");
  const [paymentMessage, setPaymentMessage] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [feeOpen, setFeeOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);

  const visibleStudents = useMemo(() => {
    const search = studentSearch.trim().toLocaleLowerCase("fr");
    return students
      .filter((student) => !selectedClassId || student.classe_id === selectedClassId)
      .filter((student) => !search || student.nom.toLocaleLowerCase("fr").includes(search))
      .slice(0, 80);
  }, [students, selectedClassId, studentSearch]);

  const selectedStudent = students.find((student) => student.id === studentId);
  const availablePaymentFees = fees.filter(
    (fee) => fee.classe_id === selectedStudent?.classe_id && fee.annee_scolaire === schoolYear
  );
  const effectiveFeeId = availablePaymentFees.some((fee) => fee.id === feeId)
    ? feeId
    : availablePaymentFees[0]?.id ?? "";
  const loadFees = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedClassId) params.set("classe", selectedClassId);
      const response = await fetch(`/api/scolarite/frais?${params.toString()}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) throw new Error(await readError(response));
      const body = await response.json() as { frais: Fee[] };
      setFees(body.frais ?? []);
    } catch (error) {
      setFeeMessage(error instanceof Error ? error.message : "Impossible de charger les frais.");
    } finally {
      setLoading(false);
    }
  }, [selectedClassId]);

  async function loadPaymentHistory(id: string) {
    if (!id) {
      setPayments([]);
      return;
    }
    setHistoryError("");
    try {
      const response = await fetch(`/api/scolarite/reglements?student_id=${encodeURIComponent(id)}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) {
        setHistoryError(await readError(response));
        setPayments([]);
        return;
      }
      const body = await response.json() as { reglements: Payment[] };
      setPayments(body.reglements ?? []);
    } catch {
      setHistoryError("Réseau indisponible pour l'historique des règlements.");
      setPayments([]);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadFees(); }, 0);
    return () => window.clearTimeout(timer);
    // selectedClassId is the only fetch filter.
  }, [loadFees]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadPaymentHistory(studentId); }, 0);
    return () => window.clearTimeout(timer);
  }, [studentId]);

  async function createFee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittingFee(true);
    setFeeMessage("");
    try {
      const response = await fetch("/api/scolarite/frais", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classe_id: feeClassId,
          libelle: feeLabel,
          annee_scolaire: schoolYear,
          montant_gnf: Number(feeAmount),
          echeance: feeDueDate || null,
        }),
      });
      if (!response.ok) {
        setFeeMessage(await readError(response));
      } else {
        setFeeMessage("Frais enregistré.");
        setFeeOpen(false);
        setFeeAmount("");
        setFeeDueDate("");
        await loadFees();
        onChanged();
      }
    } catch {
      setFeeMessage("Réseau indisponible. Le frais n'a pas pu être confirmé.");
    } finally {
      setSubmittingFee(false);
    }
  }

  async function createPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedStudent || !effectiveFeeId) {
      setPaymentMessage("Sélectionnez un élève et un frais de sa classe.");
      return;
    }
    setSubmittingPayment(true);
    setPaymentMessage("");
    try {
      const response = await fetch("/api/scolarite/reglement", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          student_id: studentId,
          fee_id: effectiveFeeId,
          montant_gnf: Number(paymentAmount),
          recu_le: paymentDate,
          note: paymentNote.trim() || null,
        }),
      });
      if (!response.ok) {
        setPaymentMessage(await readError(response));
      } else {
        const body = await response.json() as { doublon?: boolean };
        setPaymentMessage(
          body.doublon
            ? "Règlement enregistré. Attention : une saisie identique existe déjà."
            : "Règlement enregistré."
        );
        setPaymentAmount("");
        setPaymentNote("");
        setPaymentOpen(false);
        await loadPaymentHistory(studentId);
        onChanged();
      }
    } catch {
      setPaymentMessage("Réseau indisponible. Vérifiez l'historique avant de ressaisir.");
      await loadPaymentHistory(studentId).catch(() => undefined);
    } finally {
      setSubmittingPayment(false);
    }
  }

  return (
    <section aria-label="Frais et règlements">
      <div className={styles.actionsRow}>
        <label className={styles.inlineFilter}>
          <span>Année</span>
          <input required pattern="[0-9]{4}-[0-9]{4}" value={schoolYear} onChange={(event) => onSchoolYearChange(event.target.value)} aria-label="Année scolaire" />
        </label>
        <button className={styles.buttonOutline} type="button" onClick={() => setFeeOpen(true)}>Nouveau frais</button>
        <button className={styles.button} type="button" onClick={() => setPaymentOpen(true)}>Enregistrer un règlement</button>
      </div>
      {feeMessage && <p className={styles.summaryLine} role="status" style={{ marginTop: 12 }}>{feeMessage}</p>}
      {paymentMessage && <p className={styles.summaryLine} role="status" style={{ marginTop: 12 }}>{paymentMessage}</p>}
      {loading && <p className={styles.loading}>Chargement…</p>}

      <Modal isOpen={feeOpen} onClose={() => setFeeOpen(false)} title="Nouveau frais" size="sm">
        <form className={styles.modalForm} onSubmit={createFee}>
          <label><span>Classe</span>
            <select value={feeClassId} onChange={(event) => setFeeClassId(event.target.value)} required>
              <option value="">Choisir…</option>
              {classes.map((item) => <option key={item.id} value={item.id}>{item.nom}</option>)}
            </select>
          </label>
          <label><span>Libellé</span><input required minLength={2} maxLength={120} value={feeLabel} onChange={(event) => setFeeLabel(event.target.value)} /></label>
          <label><span>Montant (GNF)</span><input required type="number" min="1" max="2147483647" step="1" value={feeAmount} onChange={(event) => setFeeAmount(event.target.value)} /></label>
          <label><span>Échéance</span><input type="date" value={feeDueDate} onChange={(event) => setFeeDueDate(event.target.value)} /></label>
          <div className={styles.actionsRow} style={{ justifyContent: "flex-end" }}>
            <button className={styles.buttonOutline} type="button" onClick={() => setFeeOpen(false)}>Annuler</button>
            <button className={styles.button} type="submit" disabled={submittingFee || !feeClassId}>{submittingFee ? "Enregistrement…" : "Créer"}</button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={paymentOpen} onClose={() => setPaymentOpen(false)} title="Enregistrer un règlement" size="sm">
        <form className={styles.modalForm} onSubmit={createPayment}>
          <label>
            <span>Rechercher</span>
            <input value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} placeholder="Nom de l’élève" />
          </label>
          <label>
            <span>Élève</span>
            <select required value={studentId} onChange={(event) => setStudentId(event.target.value)}>
              <option value="">Choisir…</option>
              {visibleStudents.map((student) => <option key={student.id} value={student.id}>{student.nom}</option>)}
            </select>
          </label>
          <label>
            <span>Frais</span>
            <select required value={effectiveFeeId} onChange={(event) => setFeeId(event.target.value)} disabled={!selectedStudent}>
              <option value="">Choisir…</option>
              {availablePaymentFees.map((fee) => <option key={fee.id} value={fee.id}>{fee.libelle} — {fee.annee_scolaire} ({formatGnf(fee.montant_gnf)})</option>)}
            </select>
          </label>
          <label><span>Montant reçu (GNF)</span><input required type="number" min="1" max="2147483647" step="1" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} /></label>
          <label><span>Date</span><input required type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} /></label>
          <label><span>Note</span><input maxLength={500} value={paymentNote} onChange={(event) => setPaymentNote(event.target.value)} placeholder="Facultative" /></label>
          {!availablePaymentFees.length && studentId && <p className={styles.error}>Aucun frais pour la classe de cet élève.</p>}
          <div className={styles.actionsRow} style={{ justifyContent: "flex-end" }}>
            <button className={styles.buttonOutline} type="button" onClick={() => setPaymentOpen(false)}>Annuler</button>
            <button className={styles.button} type="submit" disabled={submittingPayment || !studentId || !effectiveFeeId}>{submittingPayment ? "Enregistrement…" : "Enregistrer"}</button>
          </div>
        </form>
      </Modal>

      <h2 className={styles.printTitle} style={{ marginTop: 28 }}>Règlements{selectedStudent ? ` — ${selectedStudent.nom}` : ""}</h2>
      {historyError && <p className={styles.error} role="alert">{historyError}</p>}
      {studentId && (
        <table className={styles.table}>
          <thead><tr><th>Date</th><th>Frais</th><th>Montant</th><th>Note</th></tr></thead>
          <tbody>
            {payments.map((payment) => (
              <tr key={payment.id}>
                <td>{formatFrDate(payment.recu_le)}</td>
                <td>{(() => { const fee = fees.find((item) => item.id === payment.fee_id); return fee ? `${fee.libelle} — ${fee.annee_scolaire}` : "Frais archivé"; })()}</td>
                <td className={styles.num}>{formatGnf(payment.montant_gnf)}</td>
                <td>{payment.note || "—"}</td>
              </tr>
            ))}
            {payments.length === 0 && <tr><td colSpan={4} className={styles.empty}>Aucun règlement.</td></tr>}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function ComptabiliteWorkspace({ onChanged }: { onChanged: () => void }) {
  const [libelle, setLibelle] = useState("");
  const [categorie, setCategorie] = useState<(typeof CATEGORIES_DEPENSE)[number]>("fournitures");
  const [montant, setMontant] = useState("");
  const [dateDepense, setDateDepense] = useState(() => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Conakry" }));
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [expenseOpen, setExpenseOpen] = useState(false);

  async function createExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setMessage("");
    try {
      const response = await fetch("/api/comptabilite/depense", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          libelle,
          categorie,
          montant_gnf: Number(montant),
          date_depense: dateDepense,
          note: note.trim() || null,
        }),
      });
      if (!response.ok) {
        setMessage(await readError(response));
      } else {
        setMessage("Dépense enregistrée.");
        setExpenseOpen(false);
        setLibelle("");
        setMontant("");
        setNote("");
        onChanged();
      }
    } catch {
      setMessage("Réseau indisponible. La dépense n'a pas pu être confirmée.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-label="Dépenses">
      <div className={styles.actionsRow}>
        <button className={styles.button} type="button" onClick={() => setExpenseOpen(true)}>Nouvelle dépense</button>
      </div>
      {message && <p className={styles.summaryLine} role="status" style={{ marginTop: 12 }}>{message}</p>}
      <Modal isOpen={expenseOpen} onClose={() => setExpenseOpen(false)} title="Nouvelle dépense" size="sm">
        <form className={styles.modalForm} onSubmit={createExpense}>
          <label><span>Libellé</span><input required minLength={2} maxLength={120} value={libelle} onChange={(event) => setLibelle(event.target.value)} /></label>
          <label>
            <span>Catégorie</span>
            <select value={categorie} onChange={(event) => setCategorie(event.target.value as (typeof CATEGORIES_DEPENSE)[number])}>
              {CATEGORIES_DEPENSE.map((item) => <option key={item} value={item}>{CATEGORIE_DEPENSE_LABEL[item]}</option>)}
            </select>
          </label>
          <label><span>Montant (GNF)</span><input required type="number" min="1" max="2147483647" step="1" value={montant} onChange={(event) => setMontant(event.target.value)} /></label>
          <label><span>Date</span><input required type="date" value={dateDepense} onChange={(event) => setDateDepense(event.target.value)} /></label>
          <label><span>Note</span><input maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Facultative" /></label>
          <div className={styles.actionsRow} style={{ justifyContent: "flex-end" }}>
            <button className={styles.buttonOutline} type="button" onClick={() => setExpenseOpen(false)}>Annuler</button>
            <button className={styles.button} type="submit" disabled={submitting}>{submitting ? "Enregistrement…" : "Enregistrer"}</button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
