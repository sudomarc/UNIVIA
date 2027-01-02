"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type CSSProperties } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { Modal, useConfirmDialog } from "@/components/ui/Modal";

type PayrollRow = {
  teacher_id: string;
  teacher_name: string;
  total_hours: number;
  hourly_rate_gnf: number;
  salary_gnf: number;
};

const ERROR_LABELS: Record<string, string> = {
  mois_invalide: "Mois invalide.",
  mois_non_clos: "Seul un mois clos peut être finalisé.",
  paie_deja_finalisee: "La paie de ce mois est déjà finalisée.",
  aucun_enseignant: "Aucun enseignant référencé pour cet établissement.",
  enseignant_non_trouve: "Enseignant introuvable dans cet établissement.",
  code_carte_invalide: "Code carte invalide : identifiant enseignant (UUID) attendu.",
  date_invalide: "Date invalide.",
  statut_invalide: "Statut invalide.",
  permission_scan_enseignant_requise: "Le scan est réservé à la Direction et à l'Administration.",
  role_non_habilite: "Votre rôle ne permet pas d'accéder à la paie.",
  trop_de_requetes: "Trop de requêtes, réessayez dans une minute.",
  paie_indisponible: "Paie momentanément indisponible.",
  enregistrement_impossible: "Enregistrement impossible, réessayez.",
  finalisation_paie_impossible: "Finalisation impossible, réessayez.",
};

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (body as { error?: string }).error ?? "";
    throw new Error(ERROR_LABELS[code] ?? "Une erreur est survenue, réessayez.");
  }
  return body as T;
}

function formatGNF(value: number): string {
  return new Intl.NumberFormat("fr-GN", {
    style: "currency",
    currency: "GNF",
    minimumFractionDigits: 0,
  }).format(value);
}

export default function TeacherPayrollWorkspace({ slug, today, canScan }: { slug: string; today: string; canScan: boolean }) {
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  const base = `/api/schools/${encodeURIComponent(slug)}/teachers/payroll`;
  const [month, setMonth] = useState(today.slice(0, 7));
  const [finalized, setFinalized] = useState(false);
  const [payroll, setPayroll] = useState<PayrollRow[]>([]);
  const [scanCode, setScanCode] = useState("");
  const [scanStatus, setScanStatus] = useState<"present" | "absent">("present");
  const [busy, setBusy] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!month) return;
    setError("");
    try {
      const query = new URLSearchParams({ month });
      const result = await readJson<{
        month: string;
        finalized: boolean;
        rows: PayrollRow[];
      }>(await fetch(`${base}?${query.toString()}`, { credentials: "same-origin", cache: "no-store" }));
      setPayroll(result.rows ?? []);
      setFinalized(result.finalized === true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erreur lors du chargement du salaire.");
    }
  }, [base, month]);


  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const totalPayroll = useMemo(
    () => payroll.reduce((sum, row) => sum + row.salary_gnf, 0),
    [payroll]
  );

  const totalHours = useMemo(
    () => payroll.reduce((sum, row) => sum + row.total_hours, 0),
    [payroll]
  );

  async function submitScan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await readJson(
        await fetch(`${base}/scan`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            teacher_scan_code: scanCode,
            activity_date: today,
            attendance_status: scanStatus,
          }),
        })
      );
      setScanCode("");
      setScanOpen(false);
      setNotice("Présence enseignant enregistrée.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d'enregistrer la présence.");
    } finally {
      setBusy(false);
    }
  }

  function finalizePayroll() {
    requestConfirm({
      title: "Clôturer le salaire",
      message: "Confirmez-vous la clôture du salaire pour ce mois ?",
      confirmLabel: "Clôturer",
      onConfirm: async () => {
    setBusy(true);
    try {
      await readJson(await fetch(base, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month }) }));
      setNotice("Saisie de paie finalisée pour le mois.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de finaliser la paie.");
      throw cause;
    } finally {
      setBusy(false);
    }
      },
    });
  }

  return (
    <section className={styles.manager} aria-label="Calcul du salaire enseignant">
      {confirmDialog}
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Salaire enseignant</h2>
          <p className={styles.lead}>
            Salaire total ce mois :
            <span className={styles.name}>{formatGNF(totalPayroll)}</span>{" "}
            pour{" "}
            <span className={styles.name}>{totalHours.toFixed(2)} h</span>
            réparties sur{" "}
            <span className={styles.name}>{payroll.length}</span> enseignant{payroll.length > 1 ? "s" : ""}.
          </p>
        </div>
        <div className={styles.headerActions}>
          <label className={styles.field}>
            Mois
            <input
              required
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              className={styles.input}
            />
          </label>
          {canScan ? (
            <button type="button" className={styles.buttonSecondary} disabled={busy} onClick={() => setScanOpen(true)}>
              Scanner une carte enseignant
            </button>
          ) : null}
          <button type="button" className={styles.button} disabled={busy || finalized || month >= today.slice(0, 7)} title={finalized ? "Paie déjà finalisée pour ce mois" : month >= today.slice(0, 7) ? "Seul un mois clos peut être finalisé" : undefined} onClick={finalizePayroll}>
            {busy ? "Finalisation…" : finalized ? "Paie finalisée" : "Finaliser la paie du mois"}
          </button>
        </div>
      </div>
      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      {notice ? <p role="status" className={styles.success}>{notice}</p> : null}

      {/* Scan de carte enseignant */}
      {canScan ? (
      <Modal isOpen={scanOpen} onClose={() => { if (!busy) setScanOpen(false); }} title="Scan carte enseignant — présence / absence" size="md">
        <form onSubmit={submitScan} className={styles.manager}><div className={styles.formGrid}>
          <label className={styles.field}>
            Code carte enseignant
            <input
              required
              minLength={3}
              maxLength={36}
              value={scanCode}
              onChange={(event) => setScanCode(event.target.value)}
              placeholder="Identifiant enseignant (UUID de la carte)"
              className={styles.input}
            />
          </label>
          <label className={styles.field}>
            Statut
            <select value={scanStatus} onChange={(event) => setScanStatus(event.target.value as "present" | "absent")} className={styles.select}>
              <option value="present">Présent (carte scannée)</option>
              <option value="absent">Absent (carte non scannée)</option>
            </select>
          </label>
          <div className={styles.actions}>
            <button type="button" className={styles.buttonSecondary} disabled={busy} onClick={() => { setScanCode(""); setScanOpen(false); }}>Annuler</button>
            <button type="submit" disabled={busy || !scanCode} className={styles.button}>
              {busy ? "Enregistrement…" : "Enregistrer la présence"}
            </button>
          </div>
        </div></form>
      </Modal>
      ) : null}

      {/* Tableau des salaires */}
      <article className={styles.panel}>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Enseignant</th>
                <th>Taux horaire (GNF)</th>
                <th>Heures validées</th>
                <th>Salaire (GNF)</th>
                <th>Statut</th>
              </tr>
            </thead>
            <tbody>
              {payroll.length === 0 ? (
                <tr><td colSpan={5} className={styles.emptyCell}>Aucune donnée de salaire pour ce mois.</td></tr>
              ) : (
                payroll.map((row, index) => (
                  <tr key={row.teacher_id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                    <td>
                      <strong className={styles.name}>{row.teacher_name}</strong>
                    </td>
                    <td>{formatGNF(row.hourly_rate_gnf)}</td>
                    <td>{row.total_hours.toFixed(2)}</td>
                    <td className={styles.name}>{formatGNF(row.salary_gnf)}</td>
                    <td>
                      <span className={styles.statusSuccess}>{finalized ? "Finalisée" : row.salary_gnf > 0 ? "À payer" : "Aucune heure validée"}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {payroll.length > 0 && (
          <div className={styles.toolbar}>
            <span className={styles.hint}>
              Total masse salariale : <strong className={styles.name}>{formatGNF(totalPayroll)}</strong>
            </span>
          </div>
        )}
      </article>

      {/* Liste des enseignants avec taux horaire */}
      <article className={styles.panel}>
        <header className={styles.panelHeader}>
          <h3 className={styles.panelTitle}>Fiche enseignants</h3>
        </header>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Nom</th>
                <th>Prénom</th>
                <th>Taux horaire (GNF)</th>
              </tr>
            </thead>
            <tbody>
              {payroll.length === 0 ? (
                <tr><td colSpan={3} className={styles.emptyCell}>Aucun enseignant référencé.</td></tr>
              ) : (
                payroll.map((row, index) => (
                  <tr key={row.teacher_id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                    <td>
                      <strong className={styles.name}>{row.teacher_name}</strong>
                    </td>
                    <td>{formatGNF(row.hourly_rate_gnf)}</td>
                    <td>{row.total_hours.toFixed(2)} h</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}
