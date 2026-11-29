"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

type ClassItem = { id: string; nom: string };
type Fee = {
  id: string;
  classe_id: string;
  libelle: string;
  annee_scolaire: string;
  montant_gnf: number;
  echeance: string | null;
  created_at: string;
};

const money = (amount: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(amount) + " GNF";

async function requestJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error ?? "erreur");
  return body as T;
}

export default function FeeManager({ slug, classes }: { slug: string; classes: ClassItem[] }) {
  const [fees, setFees] = useState<Fee[]>([]);
  const [classId, setClassId] = useState("");
  const [label, setLabel] = useState("Frais de scolarité");
  const [schoolYear, setSchoolYear] = useState("2026-2027");
  const [amount, setAmount] = useState("");
  const [deadline, setDeadline] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const className = new Map(classes.map((item) => [item.id, item.nom]));
  const load = useCallback(async () => {
    setError("");
    try {
      const result = await requestJson<{ fees: Fee[] }>(
        await fetch(`/api/schools/${encodeURIComponent(slug)}/school-life/fees`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setFees(result.fees);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "frais_indisponibles");
    }
  }, [slug]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function createFee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await requestJson(await fetch(`/api/schools/${encodeURIComponent(slug)}/school-life/fees`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classe_id: classId,
          libelle: label,
          annee_scolaire: schoolYear,
          montant_gnf: Number(amount),
          echeance: deadline || null,
        }),
      }));
      setAmount("");
      setDeadline("");
      setNotice("Grille de frais créée.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "creation_frais_impossible");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={{ marginTop: 28, padding: 22, border: "1px solid #dce4ed", background: "#fff", borderRadius: 14 }}>
      <h2 style={{ margin: "0 0 6px", fontSize: 19 }}>Frais de scolarité</h2>
      <p style={{ margin: "0 0 18px", color: "#718197", fontSize: 13 }}>Définis les montants attendus par classe et année scolaire. Les règlements individuels sont enregistrés dans l&apos;espace Comptabilité.</p>
      <form onSubmit={createFee} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12, alignItems: "end" }}>
        <label style={{ display: "grid", gap: 6, color: "#526780", fontSize: 13, fontWeight: 600 }}>Classe
          <select required value={classId} onChange={(event) => setClassId(event.target.value)} style={{ minHeight: 42, padding: "9px 11px", border: "1px solid #d5dee8", borderRadius: 8, background: "#fff", color: "#172b45", font: "inherit" }}>
            <option value="">Choisir une classe</option>
            {classes.map((item) => <option key={item.id} value={item.id}>{item.nom}</option>)}
          </select>
        </label>
        <label style={{ display: "grid", gap: 6, color: "#526780", fontSize: 13, fontWeight: 600 }}>Libellé
          <input required minLength={2} maxLength={120} value={label} onChange={(event) => setLabel(event.target.value)} style={{ minHeight: 42, padding: "9px 11px", border: "1px solid #d5dee8", borderRadius: 8, color: "#172b45", font: "inherit" }} />
        </label>
        <label style={{ display: "grid", gap: 6, color: "#526780", fontSize: 13, fontWeight: 600 }}>Année scolaire
          <input required pattern="\d{4}-\d{4}" value={schoolYear} onChange={(event) => setSchoolYear(event.target.value)} placeholder="2026-2027" style={{ minHeight: 42, padding: "9px 11px", border: "1px solid #d5dee8", borderRadius: 8, color: "#172b45", font: "inherit" }} />
        </label>
        <label style={{ display: "grid", gap: 6, color: "#526780", fontSize: 13, fontWeight: 600 }}>Montant (GNF)
          <input required type="number" min={1} max={2147483647} step={1} value={amount} onChange={(event) => setAmount(event.target.value)} style={{ minHeight: 42, padding: "9px 11px", border: "1px solid #d5dee8", borderRadius: 8, color: "#172b45", font: "inherit" }} />
        </label>
        <label style={{ display: "grid", gap: 6, color: "#526780", fontSize: 13, fontWeight: 600 }}>Échéance (facultative)
          <input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} style={{ minHeight: 42, padding: "9px 11px", border: "1px solid #d5dee8", borderRadius: 8, color: "#172b45", font: "inherit" }} />
        </label>
        <button type="submit" disabled={busy || !classId} style={{ minHeight: 42, padding: "0 15px", border: 0, borderRadius: 8, background: "#173f70", color: "#fff", fontWeight: 650, cursor: "pointer" }}>{busy ? "Création…" : "Créer la grille"}</button>
      </form>
      {error ? <p role="alert" style={{ color: "#9c3f32", fontSize: 13 }}>{error}</p> : null}
      {notice ? <p role="status" style={{ color: "#24634b", fontSize: 13 }}>{notice}</p> : null}
      <div style={{ overflowX: "auto", marginTop: 22 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr>{["Classe", "Libellé", "Année", "Montant", "Échéance"].map((heading) => <th key={heading} style={{ textAlign: "left", padding: 10, borderBottom: "1px solid #dce4ed", color: "#526780" }}>{heading}</th>)}</tr></thead>
          <tbody>
            {fees.map((fee) => <tr key={fee.id}>
              <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{className.get(fee.classe_id) ?? "—"}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{fee.libelle}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{fee.annee_scolaire}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #edf1f5", fontWeight: 650 }}>{money(fee.montant_gnf)}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{fee.echeance ?? "—"}</td>
            </tr>)}
            {!fees.length ? <tr><td colSpan={5} style={{ padding: 14, color: "#718197" }}>Aucune grille de frais pour cet établissement.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
