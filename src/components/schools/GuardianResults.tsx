"use client";

import { useEffect, useState } from "react";
import styles from "./GuardianResults.module.css";

type Result = { id: string; student_id: string; student_name?: string; student_matricule?: string | null; average: number | null; credits_earned: number | null; decision: string | null; status: string; published_at: string | null };

export default function GuardianResults({ slug }: { slug: string }) {
  const [results, setResults] = useState<Result[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch(`/api/schools/${encodeURIComponent(slug)}/guardian/results`, { cache: "no-store" });
        const body = (await response.json()) as { results?: Result[]; error?: string };
        if (!active) return;
        if (!response.ok) {
          setError(body.error ?? "resultats_indisponibles");
          return;
        }
        setResults(body.results ?? []);
      } catch {
        if (active) setError("resultats_indisponibles");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [slug]);

  return (
    <main className={styles.wrap}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Portail parent / tuteur</p>
        <h1>Résultats publiés</h1>
        <p className={styles.subtitle}>Seuls les résultats publiés des étudiants autorisés sont visibles.</p>
      </header>
      {loading ? <div role="status" aria-label="Chargement"><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div> : null}
      {error ? <p className={styles.error}>{error === "module_dormant_desactive" ? "Le portail parent n'est pas activé." : error === "acces_refuse" ? "Aucun lien parent validé avec le périmètre résultats." : "Résultats indisponibles."}</p> : null}
      {!loading && !error ? (
        <section className={styles.card}>
          {results.length === 0 ? <p className={styles.notice}>Aucun résultat publié disponible.</p> : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>Étudiant</th><th>Moyenne</th><th>Crédits</th><th>Décision</th><th>Publié le</th></tr></thead>
                <tbody>
                  {results.map((row) => (
                    <tr key={row.id}>
                      <td>{row.student_name ?? "Étudiant"}{row.student_matricule ? ` (${row.student_matricule})` : ""}</td>
                      <td>{row.average === null ? "—" : Number(row.average).toFixed(2)}</td>
                      <td>{row.credits_earned ?? 0}</td>
                      <td>{row.decision ?? "—"}</td>
                      <td>{row.published_at ? new Date(row.published_at).toLocaleDateString("fr-FR") : "—"}</td>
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
