
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SchoolCreateForm from "@/components/schools/SchoolCreateForm";
import styles from "./PlatformConsole.module.css";

type School = {
  id: string;
  name: string;
  slug: string;
  status: "active" | "suspended";
  is_demo: boolean;
  created_at: string;
};
type Account = {
  user_id: string;
  email: string;
  full_name: string;
  school_id: string;
  role: string;
  membership_status: "active" | "suspended";
};
type Filter = "all" | "active" | "suspended";

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((body as { error?: string }).error ?? "donnees_indisponibles");
  }
  return body as T;
}

export default function PlatformEstablishmentsManager() {
  const [schools, setSchools] = useState<School[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestVersion = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestVersion.current;
    setLoading(true);
    setError("");
    try {
      const [schoolResult, accountResult] = await Promise.all([
        fetch("/api/platform/schools", { credentials: "same-origin", cache: "no-store" })
          .then((response) => readJson<{ schools: School[] }>(response)),
        fetch("/api/platform/accounts", { credentials: "same-origin", cache: "no-store" })
          .then((response) => readJson<{ accounts: Account[] }>(response)),
      ]);
      if (requestId === requestVersion.current) {
        setSchools(schoolResult.schools);
        setAccounts(accountResult.accounts);
      }
    } catch {
      if (requestId === requestVersion.current) {
        setError("Impossible de charger les établissements et leurs directeurs. Actualisez la page.");
      }
    } finally {
      if (requestId === requestVersion.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => {
      window.clearTimeout(timer);
      requestVersion.current += 1;
    };
  }, [load]);

  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("fr");
    return schools.filter((school) => {
      const director = accounts.find((account) => account.school_id === school.id && account.role === "director");
      const searchMatches = !term || [
        school.name,
        school.slug,
        director?.full_name ?? "",
        director?.email ?? "",
      ].some((value) => value.toLocaleLowerCase("fr").includes(term));
      const statusMatches = filter === "all" || school.status === filter;
      return searchMatches && statusMatches;
    });
  }, [schools, accounts, query, filter]);

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.eyebrow}>Administration centrale</p>
          <h1 className={styles.title}>Établissements</h1>
          <p className={styles.lead}>Consultez les établissements et leurs directeurs. Les dossiers scolaires sont réservés aux comptes membres actifs de chaque établissement.</p>
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.buttonSecondary} onClick={() => void load()} disabled={loading}>
            {loading ? "Actualisation…" : "Actualiser"}
          </button>
          <span className={styles.muted}>{loading ? "…" : schools.length + " établissement(s)"}</span>
        </div>
      </header>

      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Créer un établissement</h2>
            <p className={styles.panelHint}>Création d’un espace scolaire vide. Les comptes de l’équipe sont gérés séparément.</p>
          </div>
        </div>
        <div className={styles.panelBody}>
          <SchoolCreateForm onCreated={load} />
        </div>
      </section>

      <section className={styles.panel} aria-label="Liste des établissements">
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Tous les établissements</h2>
            <p className={styles.panelHint}>Recherche par établissement, slug, nom ou adresse e-mail du directeur.</p>
          </div>
        </div>
        <div className={styles.panelBody}>
          <div className={styles.toolbar}>
            <label className={styles.field + " " + styles.fieldWide}>
              Rechercher
              <input className={styles.input} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nom, slug ou directeur" />
            </label>
            <label className={styles.field}>
              Statut
              <select className={styles.select} value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
                <option value="all">Tous les statuts</option>
                <option value="active">Actif</option>
                <option value="suspended">Désactivé</option>
              </select>
            </label>
          </div>
        </div>
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
        {loading ? <p className={styles.empty} role="status">Chargement des établissements…</p> : null}
        {!loading && !error && filtered.length === 0 ? (
          <p className={styles.empty}>{schools.length ? "Aucun établissement ne correspond aux filtres." : "Aucun établissement enregistré."}</p>
        ) : null}
        {!loading && filtered.length > 0 ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Établissement</th>
                  <th>Directeur</th>
                  <th>Statut</th>
                  <th>Accès</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((school) => {
                  const director = accounts.find((account) => account.school_id === school.id && account.role === "director");
                  return (
                    <tr key={school.id}>
                      <td>
                        <div className={styles.primaryText}>{school.name}</div>
                        <div className={styles.secondaryText}>/{school.slug}{school.is_demo ? " · Démonstration" : ""}</div>
                      </td>
                      <td>
                        {director ? (
                          <>
                            <div className={styles.primaryText}>{director.full_name || "Nom non renseigné"}</div>
                            <div className={styles.secondaryText}>{director.email} · {director.membership_status === "active" ? "Compte actif" : "Compte suspendu"}</div>
                          </>
                        ) : <span className={styles.muted}>Aucun directeur rattaché</span>}
                      </td>
                      <td>
                        <span className={school.status === "active" ? styles.status + " " + styles.statusActive : styles.status + " " + styles.statusSuspended}>
                          {school.status === "active" ? "Actif" : "Désactivé"}
                        </span>
                      </td>
                      <td>
                        {school.status === "active"
                          ? <span className={styles.muted}>Compte établissement requis</span>
                          : <span className={styles.muted}>Indisponible</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </div>
  );
}
