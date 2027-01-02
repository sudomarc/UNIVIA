"use client";

import { useCallback, useEffect, useState } from "react";
import {
  previousClosedMonth,
  type MonthlyAttendanceCounts,
} from "@/lib/guardian-monthly-report";
import styles from "./GuardianMonthlyReports.module.css";

type Report = MonthlyAttendanceCounts & {
  id: string;
  student_id: string;
  student_name?: string | null;
  student_matricule?: string | null;
  month: string;
  generated_at: string;
};

type Payload = {
  school: { id: string; name: string; slug: string };
  month: string;
  reports: Report[];
};

const ERROR_LABELS: Record<string, string> = {
  module_dormant_desactive: "Le portail parent n'est pas activé pour cet établissement.",
  lien_parent_non_valide: "Aucun lien parent validé avec le périmètre présence.",
  session_requise: "Connectez-vous pour consulter ce rapport.",
  mois_invalide: "Seuls les mois clos peuvent être consultés.",
  fonctionnalite_non_deployee: "Cette fonctionnalité n'est pas encore déployée.",
};

/**
 * Page du rapport mensuel (#578) : lien direct depuis la notification.
 * Aucun identifiant d'étudiant n'est envoyé par le client ; l'API résout
 * les élèves autorisés depuis les liens du parent authentifié.
 */
export default function GuardianMonthlyReports({ slug }: { slug: string }) {
  const maxMonth = previousClosedMonth();
  const [month, setMonth] = useState(maxMonth);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/schools/${encodeURIComponent(slug)}/guardian/monthly-reports?month=${encodeURIComponent(month)}`,
        { cache: "no-store" }
      );
      const body = (await response.json()) as Payload | { error?: string };
      if (!response.ok) {
        const errorCode = "error" in body ? (body.error ?? "") : "";
        setError(ERROR_LABELS[errorCode] ?? "Rapport indisponible.");
        setPayload(null);
        return;
      }
      setPayload(body as Payload);
    } catch {
      setError("Rapport indisponible.");
      setPayload(null);
    } finally {
      setLoading(false);
    }
  }, [month, slug]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Load the monthly report from the tenant API on mount.
    void load();
  }, [load]);

  return (
    <main className={styles.wrap}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Portail parent / tuteur</p>
          <h1>Rapport mensuel de présence</h1>
          <p className={styles.subtitle}>
            Présences, absences et retards enregistrés, sans valeur estimée.
          </p>
        </div>
        <label className={styles.field}>
          Mois clos
          <input
            type="month"
            max={maxMonth}
            value={month}
            onChange={(event) => setMonth(event.target.value)}
          />
        </label>
      </header>

      {loading ? <div role="status" aria-label="Chargement du rapport"><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div> : null}
      {error ? <p className={styles.error}>{error}</p> : null}

      {payload && !loading ? (
        <section className={styles.card}>
          <h2>{payload.school.name}</h2>
          {payload.reports.length === 0 ? (
            <p className={styles.notice}>Aucun rapport disponible pour ce mois.</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Étudiant</th>
                    <th>Présences</th>
                    <th>Absences</th>
                    <th>Retards</th>
                    <th>Total pointé</th>
                  </tr>
                </thead>
                <tbody>
                  {payload.reports.map((report) => (
                    <tr key={report.id}>
                      <td>
                        {report.student_name
                          ? report.student_matricule
                            ? `${report.student_name} · ${report.student_matricule}`
                            : report.student_name
                          : "Élève"}
                      </td>
                      <td>{report.present_count}</td>
                      <td>{report.absent_count}</td>
                      <td>{report.late_count}</td>
                      <td>{report.total_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </main>
  );
}
