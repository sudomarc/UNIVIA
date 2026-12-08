"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import styles from "./DirectorDashboardLive.module.css";

type SearchResult = { id: string; kind: "Étudiant" | "Classe" | "Cours" | "Enseignant"; label: string; detail: string; href: string };

export default function DirectorGlobalSearch({ slug, enabled }: { slug: string; enabled: boolean }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const term = query.trim();
    if (!enabled || term.length < 2) {
      setResults([]);
      setError("");
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/schools/${encodeURIComponent(slug)}/search?q=${encodeURIComponent(term)}`, {
          credentials: "same-origin", cache: "no-store", signal: controller.signal,
        });
        const payload = await response.json().catch(() => ({})) as { results?: SearchResult[] };
        if (!response.ok || !Array.isArray(payload.results)) throw new Error("search_unavailable");
        setResults(payload.results);
      } catch (cause) {
        if (cause instanceof Error && cause.name === "AbortError") return;
        setResults([]);
        setError("La recherche est indisponible pour le moment.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [enabled, query, slug]);

  return (
    <section className={styles.searchPanel} aria-label="Recherche globale">
      <div className={styles.searchHeading}>
        <div><p className={styles.panelEyebrow}>RECHERCHE GLOBALE</p><h2 className={styles.panelTitle}>Retrouver une ressource</h2></div>
        <span className={styles.searchHint}>Étudiants · Classes · Cours · Enseignants</span>
      </div>
      <label className={styles.searchField}>
        <span className={styles.srOnly}>Rechercher dans l’établissement</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
          placeholder={enabled ? "Nom, matricule, classe ou cours…" : "Recherche académique non incluse dans le forfait"}
          disabled={!enabled} />
        {loading ? <span className={styles.searchLoading}>Recherche…</span> : null}
      </label>
      {error ? <p className={styles.searchMessage} role="alert">{error}</p> : null}
      {enabled && query.trim().length >= 2 && !loading && !error ? (
        <div className={styles.searchResults} aria-live="polite">
          {results.length ? results.map((item) => (
            <Link className={styles.searchResult} href={item.href} key={item.kind + item.id}>
              <span className={styles.searchResultKind}>{item.kind}</span>
              <span className={styles.searchResultMain}><strong>{item.label}</strong><small>{item.detail}</small></span>
              <span className={styles.arrow} aria-hidden="true">↗</span>
            </Link>
          )) : <p className={styles.searchMessage}>Aucun résultat dans les ressources accessibles.</p>}
        </div>
      ) : null}
    </section>
  );
}
