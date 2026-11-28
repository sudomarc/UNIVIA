"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { formatGnf } from "@/lib/scolarite";
import { CATEGORIES_DEPENSE, CATEGORIE_DEPENSE_LABEL } from "@/lib/comptabilite";
import styles from "./Dashboard.module.css";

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
  async function loadFees() {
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
  }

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
    setFeeClassId(selectedClassId);
    setStudentId("");
    setFeeId("");
  }, [selectedClassId]);

  useEffect(() => {
    void loadFees();
    // The selected class is the only fetch filter; fees from other classes are not needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClassId]);

  useEffect(() => {
    if (selectedStudent && !availablePaymentFees.some((fee) => fee.id === feeId)) {
      setFeeId(availablePaymentFees[0]?.id ?? "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId, fees]);

  useEffect(() => {
    void loadPaymentHistory(studentId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    if (!selectedStudent || !feeId) {
      setPaymentMessage("Sélectionne un élève et un frais de sa classe.");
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
          fee_id: feeId,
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
        await loadPaymentHistory(studentId);
        onChanged();
      }
    } catch {
      setPaymentMessage("Réseau indisponible. Vérifie l'historique avant de ressaisir.");
      await loadPaymentHistory(studentId).catch(() => undefined);
    } finally {
      setSubmittingPayment(false);
    }
  }

  return (
    <section aria-label="Gestion des frais et des règlements">
      <div className={styles.actionsRow}>
        <label className={styles.inlineFilter}>
          <span>Année scolaire (AAAA-AAAA)</span>
          <input required pattern="[0-9]{4}-[0-9]{4}" value={schoolYear} onChange={(event) => onSchoolYearChange(event.target.value)} />
        </label>
        <div className={styles.inlineFilter}>
          <span>Classe pour les nouveaux frais</span>
          <select value={feeClassId} onChange={(event) => setFeeClassId(event.target.value)} required>
            <option value="">Sélectionner</option>
            {classes.map((item) => <option key={item.id} value={item.id}>{item.nom}</option>)}
          </select>
        </div>
      </div>

      <h2 className={styles.printTitle}>Créer un frais de scolarité</h2>
      <form className={styles.filters} onSubmit={createFee}>
        <label><span>Libellé</span><input required minLength={2} maxLength={120} value={feeLabel} onChange={(event) => setFeeLabel(event.target.value)} /></label>
        <label><span>Montant (GNF)</span><input required type="number" min="1" max="2147483647" step="1" value={feeAmount} onChange={(event) => setFeeAmount(event.target.value)} /></label>
        <label><span>Échéance</span><input type="date" value={feeDueDate} onChange={(event) => setFeeDueDate(event.target.value)} /></label>
        <div><button className={styles.button} type="submit" disabled={submittingFee || !feeClassId}>{submittingFee ? "Enregistrement…" : "Créer le frais"}</button></div>
      </form>
      {feeMessage && <p className={styles.summaryLine} role="status">{feeMessage}</p>}
      {loading && <p className={styles.loading}>Chargement des frais…</p>}

      <h2 className={styles.printTitle}>Enregistrer un règlement</h2>
      <form className={styles.filters} onSubmit={createPayment}>
        <label>
          <span>Rechercher un élève</span>
          <input value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} placeholder="Nom de l'élève" />
        </label>
        <label>
          <span>Élève</span>
          <select required value={studentId} onChange={(event) => setStudentId(event.target.value)}>
            <option value="">Sélectionner</option>
            {visibleStudents.map((student) => <option key={student.id} value={student.id}>{student.nom}</option>)}
          </select>
        </label>
        <label>
          <span>Frais</span>
          <select required value={feeId} onChange={(event) => setFeeId(event.target.value)} disabled={!selectedStudent}>
            <option value="">Sélectionner</option>
            {availablePaymentFees.map((fee) => <option key={fee.id} value={fee.id}>{fee.libelle} — {fee.annee_scolaire} ({formatGnf(fee.montant_gnf)})</option>)}
          </select>
        </label>
        <label><span>Montant reçu (GNF)</span><input required type="number" min="1" max="2147483647" step="1" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} /></label>
        <label><span>Date du règlement</span><input required type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} /></label>
        <label><span>Note (facultative)</span><input maxLength={500} value={paymentNote} onChange={(event) => setPaymentNote(event.target.value)} /></label>
        <div><button className={styles.button} type="submit" disabled={submittingPayment || !studentId || !feeId}>{submittingPayment ? "Enregistrement…" : "Enregistrer le règlement"}</button></div>
      </form>
      {paymentMessage && <p className={styles.summaryLine} role="status">{paymentMessage}</p>}
      {!availablePaymentFees.length && studentId && <p className={styles.error}>Aucun frais n'est configuré pour la classe de cet élève.</p>}

      <h2 className={styles.printTitle}>Historique des règlements</h2>
      {historyError && <p className={styles.error} role="alert">{historyError}</p>}
      {studentId && (
        <table className={styles.table}>
          <thead><tr><th>Date</th><th>Frais</th><th>Montant</th><th>Note</th></tr></thead>
          <tbody>
            {payments.map((payment) => (
              <tr key={payment.id}>
                <td>{payment.recu_le}</td>
                <td>{(() => { const fee = fees.find((item) => item.id === payment.fee_id); return fee ? `${fee.libelle} — ${fee.annee_scolaire}` : "Frais archivé"; })()}</td>
                <td className={styles.num}>{formatGnf(payment.montant_gnf)}</td>
                <td>{payment.note || "—"}</td>
              </tr>
            ))}
            {payments.length === 0 && <tr><td colSpan={4} className={styles.empty}>Aucun règlement pour cet élève.</td></tr>}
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
    <section aria-label="Saisie d'une dépense">
      <h2 className={styles.printTitle}>Enregistrer une dépense</h2>
      <form className={styles.filters} onSubmit={createExpense}>
        <label><span>Libellé</span><input required minLength={2} maxLength={120} value={libelle} onChange={(event) => setLibelle(event.target.value)} /></label>
        <label>
          <span>Catégorie</span>
          <select value={categorie} onChange={(event) => setCategorie(event.target.value as (typeof CATEGORIES_DEPENSE)[number])}>
            {CATEGORIES_DEPENSE.map((item) => <option key={item} value={item}>{CATEGORIE_DEPENSE_LABEL[item]}</option>)}
          </select>
        </label>
        <label><span>Montant (GNF)</span><input required type="number" min="1" max="2147483647" step="1" value={montant} onChange={(event) => setMontant(event.target.value)} /></label>
        <label><span>Date</span><input required type="date" value={dateDepense} onChange={(event) => setDateDepense(event.target.value)} /></label>
        <label><span>Note (facultative)</span><input maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></label>
        <div><button className={styles.button} type="submit" disabled={submitting}>{submitting ? "Enregistrement…" : "Enregistrer la dépense"}</button></div>
      </form>
      {message && <p className={styles.summaryLine} role="status">{message}</p>}
    </section>
  );
}
