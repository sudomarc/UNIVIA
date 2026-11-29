"use client";

import { useMemo, useState, type CSSProperties, type FormEvent } from "react";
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
    trop_de_requetes: "Trop de demandes. Réessaie dans une minute.",
  };
  return labels[code] ?? "Une erreur est survenue. Vérifie les informations et réessaie.";
}

const fieldStyle: CSSProperties = {
  display: "grid",
  gap: 6,
  color: "#526780",
  fontSize: 13,
  fontWeight: 600,
};
const inputStyle: CSSProperties = {
  width: "100%",
  minHeight: 42,
  padding: "9px 11px",
  border: "1px solid #d5dee8",
  borderRadius: 8,
  background: "#fff",
  color: "#172b45",
  font: "inherit",
  fontWeight: 450,
};
const buttonStyle: CSSProperties = {
  minHeight: 40,
  padding: "0 15px",
  border: 0,
  borderRadius: 8,
  background: "#173f70",
  color: "#fff",
  fontWeight: 650,
  cursor: "pointer",
};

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

  async function recordPayment(event: FormEvent<HTMLFormElement>) {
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
      setError(errorLabel(cause instanceof Error ? cause.message : "reglement_impossible"));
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
    <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,420px),1fr))", gap: 18, marginTop: 28 }}>
      <article style={{ padding: 22, border: "1px solid #dce4ed", background: "#fff", borderRadius: 14 }}>
        <h2 style={{ margin: "0 0 6px", fontSize: 19 }}>Enregistrer un règlement</h2>
        <p style={{ margin: "0 0 18px", color: "#718197", fontSize: 13, lineHeight: 1.5 }}>Recherche limitée aux informations nécessaires au rapprochement des frais de scolarité.</p>
        <form onSubmit={lookup} style={{ display: "grid", gap: 10 }}>
          <label style={fieldStyle}>Nom ou matricule de l&apos;élève
            <input style={inputStyle} minLength={2} maxLength={80} required value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nom, prénom ou code QR" />
          </label>
          <button style={buttonStyle} type="submit" disabled={loading !== null}>{loading === "lookup" ? "Recherche…" : "Rechercher l'élève"}</button>
        </form>
        {results.length ? (
          <div style={{ display: "grid", gap: 8, marginTop: 16 }}>
            <label style={fieldStyle}>Élève trouvé
              <select style={inputStyle} value={selectedStudentId} onChange={(event) => {
                const next = results.find((item) => item.id === event.target.value);
                setSelectedStudentId(event.target.value);
                setSelectedFeeId(next?.fees[0]?.id ?? "");
              }}>
                <option value="">Choisir un élève</option>
                {results.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.classe} · {item.code_qr}</option>)}
              </select>
            </label>
          </div>
        ) : null}
        {selectedStudent ? (
          <form onSubmit={recordPayment} style={{ display: "grid", gap: 10, marginTop: 12, paddingTop: 14, borderTop: "1px solid #edf1f5" }}>
            <label style={fieldStyle}>Frais à régler
              <select style={inputStyle} required value={selectedFeeId} onChange={(event) => setSelectedFeeId(event.target.value)}>
                <option value="">Choisir des frais</option>
                {selectedStudent.fees.map((fee) => <option key={fee.id} value={fee.id}>{fee.libelle} · {fee.annee_scolaire} · {MONEY(fee.montant_gnf)}</option>)}
              </select>
            </label>
            {!selectedStudent.fees.length ? <p style={{ color: "#8a4d35", fontSize: 13 }}>Aucun frais n&apos;est défini pour la classe de cet élève.</p> : null}
            <label style={fieldStyle}>Montant reçu (GNF)
              <input style={inputStyle} required type="number" min={1} max={2147483647} step={1} value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} />
            </label>
            <label style={fieldStyle}>Date du règlement
              <input style={inputStyle} required type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} />
            </label>
            <label style={fieldStyle}>Note / référence du reçu (facultatif)
              <input style={inputStyle} maxLength={500} value={paymentNote} onChange={(event) => setPaymentNote(event.target.value)} />
            </label>
            <button style={buttonStyle} type="submit" disabled={loading !== null || !selectedStudent.fees.length}>{loading === "payment" ? "Enregistrement…" : "Enregistrer le règlement"}</button>
          </form>
        ) : null}
      </article>

      <article style={{ padding: 22, border: "1px solid #dce4ed", background: "#fff", borderRadius: 14 }}>
        <h2 style={{ margin: "0 0 6px", fontSize: 19 }}>Enregistrer une dépense</h2>
        <p style={{ margin: "0 0 18px", color: "#718197", fontSize: 13, lineHeight: 1.5 }}>Saisie d&apos;un libellé, d&apos;une catégorie, d&apos;un montant et d&apos;une date. Aucun document bancaire n&apos;est demandé.</p>
        <form onSubmit={recordExpense} style={{ display: "grid", gap: 10 }}>
          <label style={fieldStyle}>Libellé
            <input style={inputStyle} required minLength={2} maxLength={160} value={expenseLabel} onChange={(event) => setExpenseLabel(event.target.value)} />
          </label>
          <label style={fieldStyle}>Catégorie
            <select style={inputStyle} value={expenseCategory} onChange={(event) => setExpenseCategory(event.target.value)}>
              {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label style={fieldStyle}>Montant (GNF)
            <input style={inputStyle} required type="number" min={1} max={2147483647} step={1} value={expenseAmount} onChange={(event) => setExpenseAmount(event.target.value)} />
          </label>
          <label style={fieldStyle}>Date de la dépense
            <input style={inputStyle} required type="date" value={expenseDate} onChange={(event) => setExpenseDate(event.target.value)} />
          </label>
          <label style={fieldStyle}>Note (facultatif)
            <input style={inputStyle} maxLength={500} value={expenseNote} onChange={(event) => setExpenseNote(event.target.value)} />
          </label>
          <button style={buttonStyle} type="submit" disabled={loading !== null}>{loading === "expense" ? "Enregistrement…" : "Enregistrer la dépense"}</button>
        </form>
      </article>
      {error ? <p role="alert" style={{ gridColumn: "1 / -1", margin: 0, color: "#9c3f32", fontSize: 13 }}>{error}</p> : null}
      {notice ? <p role="status" style={{ gridColumn: "1 / -1", margin: 0, color: "#24634b", fontSize: 13 }}>{notice}</p> : null}
    </section>
  );
}
