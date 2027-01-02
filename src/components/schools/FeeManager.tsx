"use client";

import { useCallback, useEffect, useState, type FormEvent, type CSSProperties } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { apiErrorLabel, formatFrDate } from "@/lib/display-labels";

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

const ERROR_LABELS: Record<string, string> = {
  classe_invalide: "La classe sélectionnée n'appartient pas à cet établissement.",
  champs_invalides: "Vérifiez les champs saisis.",
  montant_invalide: "Le montant doit être un nombre positif.",
  annee_invalide: "L'année académique doit être au format 2026-2027.",
  echeance_invalide: "La date d'échéance n'est pas valide.",
  permission_scolarite_requise: "Votre rôle ne permet pas de gérer les frais.",
  permission_refusee: "Votre rôle ne permet pas de gérer les frais.",
  trop_de_requetes: "Trop de demandes. Réessayez dans une minute.",
  session_requise: "Votre session a expiré. Reconnectez-vous.",
};

async function requestJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      apiErrorLabel((body as { error?: string }).error, ERROR_LABELS, "Les frais sont indisponibles pour le moment. Réessayez.")
    );
  }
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
  const [showForm, setShowForm] = useState(false);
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
      setError(cause instanceof Error ? cause.message : "Les frais sont indisponibles pour le moment.");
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
      setShowForm(false);
      setNotice("Grille de frais créée.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La grille de frais n'a pas pu être créée.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.manager} aria-label="Gestion des frais de scolarité">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Frais</h2>
          <p className={styles.lead}>{fees.length} grille{fees.length > 1 ? "s" : ""}</p>
        </div>
        <div className={styles.headerActions}><ActionMenu label="Plus d'actions" items={[{ label: "Actualiser", onSelect: () => void load() }]} /><button type="button" className={styles.button} onClick={() => setShowForm(true)}>+ Nouvelle grille</button></div>
      </div>
      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      {notice ? <p role="status" className={styles.success}>{notice}</p> : null}
      {/* Fermeture gardée pendant la création : Échap/voile/Annuler ne ferment pas en plein envoi. */}
      <Modal isOpen={showForm} onClose={() => { if (!busy) setShowForm(false); }} title="Nouvelle grille de frais" size="md">
        <form onSubmit={createFee} className={styles.manager}><div className={styles.formGrid}>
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
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.buttonSecondary} disabled={busy} onClick={() => setShowForm(false)}>Annuler</button>
            <button type="submit" disabled={busy || !classId} className={styles.button}>{busy ? "Création…" : "Créer"}</button>
          </div>
        </form>
      </Modal>

      <article className={styles.panel}>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr>{["Classe", "Libellé", "Année", "Montant", "Échéance"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
            <tbody>
              {fees.map((fee, index) => (
                <tr key={fee.id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                  <td>{className.get(fee.classe_id) ?? "—"}</td>
                  <td><strong className={styles.name}>{fee.libelle}</strong></td>
                  <td>{fee.annee_scolaire}</td>
                  <td><strong>{money(fee.montant_gnf)}</strong></td>
                  <td>{formatFrDate(fee.echeance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!fees.length ? (
          <EmptyState title="Aucune grille" description="Créez la première grille de frais." action={<button type="button" className={styles.button} onClick={() => setShowForm(true)}>+ Nouvelle grille</button>} />
        ) : null}
      </article>
    </section>
  );
}
