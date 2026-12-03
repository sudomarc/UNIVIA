"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import styles from "@/components/dashboard/Management.module.css";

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
    <section className={styles.manager} aria-label="Gestion des frais de scolarité">
      <article className={styles.panel}>
        <div className={styles.pagination}>
          <div>
            <h2 className={styles.panelTitle}>Créer une grille de frais</h2>
            <p className={styles.hint}>Définissez les montants attendus par classe et année académique. Les règlements individuels restent gérés dans Comptabilité.</p>
          </div>
        </div>
        <form onSubmit={createFee} className={styles.formGrid} style={{ marginTop: 16 }}>
          <label className={styles.field}>Classe
            <select required value={classId} onChange={(event) => setClassId(event.target.value)} className={styles.select}>
              <option value="">Choisir une classe</option>
              {classes.map((item) => <option key={item.id} value={item.id}>{item.nom}</option>)}
            </select>
          </label>
          <label className={styles.field}>Libellé
            <input required minLength={2} maxLength={120} value={label} onChange={(event) => setLabel(event.target.value)} className={styles.input} />
          </label>
          <label className={styles.field}>Année académique
            <input required pattern="\d{4}-\d{4}" value={schoolYear} onChange={(event) => setSchoolYear(event.target.value)} placeholder="2026-2027" className={styles.input} />
          </label>
          <label className={styles.field}>Montant (GNF)
            <input required type="number" min={1} max={2147483647} step={1} value={amount} onChange={(event) => setAmount(event.target.value)} className={styles.input} />
          </label>
          <label className={styles.field}>Échéance (facultative)
            <input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} className={styles.input} />
          </label>
          <div className={styles.actions}>
            <button type="submit" disabled={busy || !classId} className={styles.button}>{busy ? "Création…" : "Créer la grille"}</button>
          </div>
        </form>
        {error ? <p role="alert" className={styles.error}>{error}</p> : null}
        {notice ? <p role="status" className={styles.success}>{notice}</p> : null}
      </article>

      <article className={styles.panel}>
        <div className={styles.pagination}>
          <div>
            <h2 className={styles.panelTitle}>Grilles enregistrées</h2>
            <p className={styles.hint}>{fees.length} grille(s) de frais.</p>
          </div>
          <button type="button" className={styles.buttonSecondary} onClick={() => void load()}>Actualiser</button>
        </div>
        <div className={styles.tableWrap} style={{ marginTop: 14 }}>
          <table className={styles.table}>
            <thead><tr>{["Classe", "Libellé", "Année", "Montant", "Échéance"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
            <tbody>
              {fees.map((fee) => (
                <tr key={fee.id}>
                  <td>{className.get(fee.classe_id) ?? "—"}</td>
                  <td><strong className={styles.name}>{fee.libelle}</strong></td>
                  <td>{fee.annee_scolaire}</td>
                  <td><strong>{money(fee.montant_gnf)}</strong></td>
                  <td>{fee.echeance ?? "—"}</td>
                </tr>
              ))}
              {!fees.length ? <tr><td colSpan={5} className={styles.empty}>Aucune grille de frais pour cet établissement.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <p className={styles.hint} style={{ marginTop: 10 }}>La modification et la suppression des grilles ne sont pas encore exposées dans l&apos;interface.</p>
      </article>
    </section>
  );
}
