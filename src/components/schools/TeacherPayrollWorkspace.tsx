"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { Modal } from "@/components/ui/Modal";

type Teacher = {
  id: string;
  nom: string;
  prenom: string | null;
  hourly_rate_gnf: number | null;
};
type PayrollRow = {
  teacher_id: string;
  teacher_name: string;
  total_hours: number;
  hourly_rate_gnf: number;
  salary_gnf: number;
};

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error ?? "erreur");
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
  const base = `/api/schools/${encodeURIComponent(slug)}/teachers/payroll`;
  const [month, setMonth] = useState(today.slice(0, 7));
  const [teachers, setTeachers] = useState<Teacher[]>([]);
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
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erreur lors du chargement du salaire.");
    }
  }, [base, month]);

  const loadTeachers = useCallback(async () => {
    setError("");
    try {
      const teachersResult = await readJson<{ teachers: Teacher[] }>(
        await fetch(
          `/api/schools/${encodeURIComponent(slug)}/teachers?${new URLSearchParams({ limit: "100" }).toString()}`,
          { credentials: "same-origin", cache: "no-store" }
        )
      );
      setTeachers(teachersResult.teachers ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erreur lors du chargement des enseignants.");
    }
  }, [slug]);

  useEffect(() => {
    const t1 = window.setTimeout(() => void loadTeachers(), 0);
    const t2 = window.setTimeout(() => void load(), 0);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [loadTeachers, load]);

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
      await loadTeachers();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d'enregistrer la présence.");
    } finally {
      setBusy(false);
    }
  }

  async function finalizePayroll() {
    if (!window.confirm("Confirmez-vous la clôture du salaire pour ce mois ?")) return;
    setBusy(true);
    try {
      await readJson(await fetch(base, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month }) }));
      setNotice("Saisie de paie finalisée pour le mois.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de finaliser la paie.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.manager} aria-label="Calcul du salaire enseignant">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Salaire enseignant</h2>
          <p className={styles.lead}>
            Salaire total ce mois :
            <span className={styles.name}>{formatGNF(totalPayroll)}</span>{" "}
            pour{" "}
            <span className={styles.name}>{totalHours.toFixed(2)} h</span>
            réparties sur{" "}
            <span className={styles.name}>{payroll.length}</span> enseignant{totalPayroll > 1 ? "s" : ""}.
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
          <button type="button" className={styles.button} disabled={busy} onClick={finalizePayroll}>
            {busy ? "Finalisation…" : "Finaliser la paie du mois"}
          </button>
        </div>
      </div>
      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      {notice ? <p role="status" className={styles.success}>{notice}</p> : null}

      {/* Scan de carte enseignant */}
      {canScan ? (
      <Modal isOpen={scanOpen} onClose={() => setScanOpen(false)} title="Scan carte enseignant — présence / absence" size="md">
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
            <button type="button" className={styles.buttonSecondary} onClick={() => { setScanCode(""); setScanOpen(false); }}>Annuler</button>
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
                payroll.map((row) => (
                  <tr key={row.teacher_id}>
                    <td>
                      <strong className={styles.name}>{row.teacher_name}</strong>
                    </td>
                    <td>{formatGNF(row.hourly_rate_gnf)}</td>
                    <td>{row.total_hours.toFixed(2)}</td>
                    <td className={styles.name}>{formatGNF(row.salary_gnf)}</td>
                    <td>
                      <span className={styles.statusSuccess}>À payer</span>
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
              {teachers.length === 0 ? (
                <tr><td colSpan={3} className={styles.emptyCell}>Aucun enseignant référencé.</td></tr>
              ) : (
                teachers.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <strong className={styles.name}>{t.nom}</strong>
                    </td>
                    <td>{t.prenom ?? "—"}</td>
                    <td>{formatGNF(t.hourly_rate_gnf ?? 0)}</td>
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
