
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SchoolCreateForm from "@/components/schools/SchoolCreateForm";
import styles from "./PlatformConsole.module.css";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";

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
  const [showCreate, setShowCreate] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [visibleCount, setVisibleCount] = useState(25);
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
          <h1 className={styles.title}>Établissements</h1>
          <p className={styles.lead}>{schools.length} établissement{schools.length > 1 ? "s" : ""}</p>
        </div>
        <div className={styles.headerActions}>
          <ActionMenu label="Plus d'actions" items={[{ label: "Actualiser", disabled: loading, onSelect: () => void load() }]} />
          <button type="button" className={styles.button} onClick={() => setShowCreate(true)}>Nouvel établissement</button>
        </div>
      </header>

      <Modal isOpen={showCreate} onClose={() => setShowCreate(false)} title="Nouvel établissement" size="md">
        <SchoolCreateForm onCreated={async () => { setShowCreate(false); await load(); }} />
      </Modal>

      <div className={styles.toolbar}>
        <label className={styles.searchBar}>
          <input className={styles.input} value={query} onChange={(event) => { setQuery(event.target.value); setVisibleCount(25); }} placeholder="Rechercher un établissement…" aria-label="Rechercher par établissement, slug ou directeur" />
        </label>
        <button type="button" className={styles.buttonSecondary} aria-expanded={showFilters} onClick={() => setShowFilters((value) => !value)}>Filtres</button>
        {showFilters ? (
          <label className={styles.field}>
            Statut
            <select className={styles.select} value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
              <option value="all">Tous les statuts</option>
              <option value="active">Actif</option>
              <option value="suspended">Désactivé</option>
            </select>
          </label>
        ) : null}
      </div>

      <section className={styles.panel} aria-label="Liste des établissements">
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
        {loading && !schools.length ? (
          <div className={styles.skeletonList} aria-hidden="true">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
            ))}
          </div>
        ) : null}
        {!loading && !error && filtered.length === 0 ? (
          <EmptyState title={schools.length ? "Aucun résultat" : "Aucun établissement"} description={schools.length ? "Essayez un autre terme." : "Créez le premier établissement."} action={schools.length ? undefined : <button type="button" className={styles.button} onClick={() => setShowCreate(true)}>Nouvel établissement</button>} />
        ) : null}
        {filtered.length > 0 ? (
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
                {filtered.slice(0, visibleCount).map((school) => {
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
      {filtered.length > visibleCount ? (
        <div className={styles.pagination}>
          <span className={styles.hint}>{visibleCount} sur {filtered.length}</span>
          <button type="button" className={styles.buttonSecondary} onClick={() => setVisibleCount((value) => value + 25)}>Afficher plus</button>
        </div>
      ) : null}
    </div>
  );
}
