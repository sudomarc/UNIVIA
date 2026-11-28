"use client";


import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { buildAbsences, formatPresenceAt, STATUT_LABEL, statutEleve, type StatutPresence } from "@/lib/absences";
import { formatGnf } from "@/lib/scolarite";
import { libelleSolde } from "@/lib/comptabilite";
import { ComptabiliteWorkspace, ScolariteWorkspace } from "./FinancialWorkspaces";
import { studentPhotoSrc } from "@/lib/student-photo-url";
import { getDashboardFilters, isDashboardViewEnabled, isDeveloperView, type DashboardView } from "@/lib/dashboard-navigation";
import { StudentsManager, CoursesManager, AttendanceManager, UsersManager, AuditManager, PasswordManager, DeveloperWorkspace, DemoDataManager, DeveloperSettings } from "./ManagementViews";
import { TeachersManager } from "./TeachersManager";
import styles from "./Dashboard.module.css";
import Shell from "./Shell";

/**
 * Dashboard direction — données RÉELLES via GET /api/dashboard.
 * Distinction métier : présent (scan serveur) / non pointé (cours non terminé)
 * / absent (cours terminé sans scan). Jamais de mock en production.
 * Habillage Enterprise Light (docs/design-brief.md + direction visuelle retenue).
 */

const TIME_ZONE = "Africa/Conakry";

type Classe = { id: string; nom: string; is_demo?: boolean };
type Cours = {
  id: string;
  nom: string;
  classe_id: string;
  salle: string | null;
  heure_debut: string;
  heure_fin: string;
  jour_semaine: number;
};
type Eleve = {
  id: string;
  nom: string;
  code_qr: string;
  classe_id: string;
  photo_url?: string | null;
  scans: number;
  presences: Array<{ course_id: string; scanned_at: string }>;
  absences: Array<{ course_id: string; motif?: string | null }>;
};
type ActivityEvent = { id: string; actor_role: string | null; action: string; entity_table: string; entity_id: string | null; created_at: string };
type DashboardData = {
  date: string;
  jour_semaine: number;
  classes: Classe[];
  cours_prevus: Cours[];
  cours_semaine: Cours[];
  cours_disponibles: Cours[];
  effectif: number;
  presents: number;
  scans: number;
  presences_enregistrees: number;
  alerts: Array<{
    id: string;
    type: "schedule_conflict";
    conflict: "class" | "teacher" | "room";
    course_id: string;
    course_name: string;
    other_course_id: string;
    other_course_name: string;
    jour_semaine: number;
    message: string;
  }>;
  eleves: Eleve[];
  demo_mode?: boolean;
  role?: "admin" | "dev";
};

type Vue = DashboardView;

const PAGE_META: Record<Vue, { title: string; description: string }> = {
  general: { title: "Vue générale", description: "Suivi des présences en temps réel" },
  absences: { title: "Absences", description: "Élèves absents dans les cours terminés" },
  classes: { title: "Classes", description: "Effectifs et activité par classe" },
  cours: { title: "Cours", description: "Planning et pointages des cours" },
  eleves: { title: "Élèves", description: "Suivi individuel des présences" },
  cartes: { title: "Cartes QR", description: "Cartes d’identification à imprimer" },
  "gestion-eleves": { title: "Gestion des élèves", description: "Créer, modifier, archiver et importer les fiches" },
  "gestion-cours": { title: "Gestion des cours", description: "Gérer les cours, enseignants et horaires" },
  enseignants: { title: "Gestion des enseignants", description: "Fiches, matières, emploi du temps, activités validées et salaires mensuels" },
  presences: { title: "Gestion des présences", description: "Enregistrer et corriger les présences" },
  developpeur: { title: "Espace développeur", description: "Outils techniques et configuration de VerifyCheck" },
  utilisateurs: { title: "Comptes utilisateurs", description: "Gérer les accès ADMIN et DEV" },
  journal: { title: "Journal d’audit détaillé", description: "Consulter les traces et les changements détaillés" },
  "jeux-test": { title: "Jeux de test", description: "Gérer l’environnement de démonstration isolé" },
  parametres: { title: "Paramètres de l’application", description: "Consulter l’état de configuration des services" },
  securite: { title: "Sécurité du compte", description: "Mettre à jour ton mot de passe" },
  scolarite: { title: "Scolarité", description: "Suivi des frais de scolarité" },
  comptabilite: { title: "Comptabilité", description: "Recettes, dépenses et soldes de l’établissement" },
};

type StatutFrais = "regle" | "partiel" | "impaye" | "sans-frais";
type ScolariteLigne = {
  eleve_id: string;
  eleve: string;
  classe_id: string;
  classe: string;
  photo_url?: string | null;
  attendu_gnf: number;
  regle_gnf: number;
  solde_gnf: number;
  statut: StatutFrais;
};
type ScolariteData = {
  lignes: ScolariteLigne[];
  par_classe: Array<{
    classe_id: string;
    classe: string;
    eleves: number;
    attendu_gnf: number;
    regle_gnf: number;
    solde_gnf: number;
    taux: number;
  }>;
  totaux: { eleves: number; attendu_gnf: number; regle_gnf: number; solde_gnf: number; taux: number };
};

type ComptabiliteEcriture = {
  id: string;
  date: string;
  type: "recette" | "depense";
  libelle: string;
  categorie: string | null;
  montant_gnf: number;
};
type ComptabiliteData = {
  ecritures: ComptabiliteEcriture[];
  par_categorie: Array<{ categorie: string; montant_gnf: number }>;
  totaux: { recettes_gnf: number; depenses_gnf: number; solde_gnf: number; nb_ecritures: number };
};

const STATUT_FRAIS_LABEL: Record<StatutFrais, string> = {
  regle: "RÉGLÉ",
  partiel: "PARTIEL",
  impaye: "IMPAYÉ",
  "sans-frais": "AUCUN FRAIS",
};

const CATEGORIE_LABEL: Record<string, string> = {
  salaires: "Salaires",
  fournitures: "Fournitures",
  entretien: "Entretien",
  transport: "Transport",
  energie: "Énergie",
  loyer: "Loyer",
  autre: "Autre",
};

const dateLabelFormatter = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: TIME_ZONE,
});

function todayConakry(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function nowMinutesConakry(): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

/** Helper pour construire l'instant scolaire courant pour les fonctions de lib/absences. */
function nowConakry(): { jour: string; minutes: number } {
  return { jour: todayConakry(), minutes: nowMinutesConakry() };
}

function statutClass(statut: StatutPresence): string {
  const key = statut === "non-pointe" ? "nonPointe" : statut;
  return `${styles.pastille} ${key}`;
}

/** Réutilise les couleurs de pastille existantes pour les statuts de frais. */
const SCOLARITE_CLASS: Record<StatutFrais, string> = {
  regle: "present",
  partiel: "nonPointe",
  impaye: "absent",
  "sans-frais": "sansFrais",
};

function statutFraisClass(statut: StatutFrais): string {
  const key = SCOLARITE_CLASS[statut];
  return `${styles.pastille} ${key}`;
}

export default function DashboardClient() {
  const router = useRouter();
  const [vue, setVue] = useState<Vue>("general");
  const [date, setDate] = useState(todayConakry());
  const [demoMode, setDemoMode] = useState(false);
  const [classe, setClasse] = useState<string>("");
  const [cours, setCours] = useState<string>("");
  const [data, setData] = useState<DashboardData | null>(null);
  const [role, setRole] = useState<"admin" | "dev">("admin");
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [activityError, setActivityError] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [classeNom, setClasseNom] = useState<string>("");

  const [statutScolarite, setStatutScolarite] = useState<"" | StatutFrais>("");
  const [anneeScolaire, setAnneeScolaire] = useState(() => {
    const now = new Date();
    const start = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
    return `${start}-${start + 1}`;
  });
  const [scolarite, setScolarite] = useState<ScolariteData | null>(null);
  const [scolariteError, setScolariteError] = useState<string | null>(null);
  const [scolariteLoading, setScolariteLoading] = useState(false);
  const [periodeFrom, setPeriodeFrom] = useState<string>("");
  const [periodeTo, setPeriodeTo] = useState<string>("");
  const [comptabilite, setComptabilite] = useState<ComptabiliteData | null>(null);
  const [comptabiliteError, setComptabiliteError] = useState<string | null>(null);
  const [comptabiliteLoading, setComptabiliteLoading] = useState(false);

  // Resolve the authoritative role independently from academic dashboard data.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/auth/context", { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) return;
        const context = await response.json() as { role?: "admin" | "dev" };
        if (!cancelled && (context.role === "admin" || context.role === "dev")) {
          setRole(context.role);
        }
      } catch {
        // The dashboard request remains the fallback source for the current role.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Connectivité faible : on mémorise en mémoire les réponses financières déjà
  // obtenues pour ne pas les retélécharger à chaque va-et-vient entre vues.
  const scolariteCache = useRef(new Map<string, ScolariteData>());
  const comptabiliteCache = useRef(new Map<string, ComptabiliteData>());
  const [scolariteReload, setScolariteReload] = useState(0);
  const [comptabiliteReload, setComptabiliteReload] = useState(0);

  const dashboardRequestId = useRef(0);

  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    const requestId = ++dashboardRequestId.current;
    if (!silent) setLoading(true);
    setError(null);
    const params = new URLSearchParams({ date });
    if (classe) params.set("classe", classe);
    if (cours) params.set("cours", cours);
    if (demoMode) params.set("demo", "1");
    try {
      const res = await fetch(`/api/dashboard?${params.toString()}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (requestId !== dashboardRequestId.current) return;
      if (res.status === 401) {
        router.push("/login?next=%2Fdashboard");
        return;
      }
      if (!res.ok) {
        setError(res.status === 400 ? "Date invalide." : "Erreur serveur — réessaie.");
        if (!silent) setData(null);
      } else {
        const body = (await res.json()) as DashboardData;
        if (requestId !== dashboardRequestId.current) return;
        setData(body);
        if (body.role === "admin" || body.role === "dev") setRole(body.role);
        setClasseNom(classe ? (body.classes.find((c) => c.id === classe)?.nom ?? "") : "");
      }
    } catch {
      if (requestId === dashboardRequestId.current) {
        setError("Réseau indisponible.");
        if (!silent) setData(null);
      }
    } finally {
      if (requestId === dashboardRequestId.current && !silent) setLoading(false);
    }
  }, [date, classe, cours, demoMode, router]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [load]);

  // Service scolarité : chargé à la demande (vue Scolarité), avec cache mémoire.
  useEffect(() => {
    if (vue !== "scolarite") return;
    const key = `${classe}|${statutScolarite}|${anneeScolaire}`;
    const cached = scolariteCache.current.get(key);
    if (cached) {
      setScolarite(cached);
      setScolariteError(null);
      setScolariteLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setScolariteLoading(true);
      setScolariteError(null);
      const params = new URLSearchParams();
      if (classe) params.set("classe", classe);
      if (statutScolarite) params.set("statut", statutScolarite);
    if (anneeScolaire) params.set("annee_scolaire", anneeScolaire);
      if (anneeScolaire) params.set("annee_scolaire", anneeScolaire);
      try {
        const res = await fetch(`/api/scolarite?${params.toString()}`, { credentials: "same-origin", cache: "no-store" });
        if (res.status === 401) {
          router.push("/login?next=%2Fdashboard");
          return;
        }
        if (!res.ok) {
          setScolariteError("Erreur serveur — réessaie.");
          setScolarite(null);
        } else {
          const body = (await res.json()) as ScolariteData;
          scolariteCache.current.set(key, body);
          setScolarite(body);
        }
      } catch {
        setScolariteError("Réseau indisponible.");
      } finally {
        if (!cancelled) setScolariteLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [vue, classe, statutScolarite, anneeScolaire, scolariteReload, router]);

  // Service comptabilité : chargé à la demande (vue Comptabilité), avec cache mémoire.
  useEffect(() => {
    if (vue !== "comptabilite") return;
    const key = `${periodeFrom}|${periodeTo}`;
    const cached = comptabiliteCache.current.get(key);
    if (cached) {
      setComptabilite(cached);
      setComptabiliteError(null);
      setComptabiliteLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setComptabiliteLoading(true);
      setComptabiliteError(null);
      const params = new URLSearchParams();
      if (periodeFrom) params.set("from", periodeFrom);
      if (periodeTo) params.set("to", periodeTo);
      try {
        const res = await fetch(`/api/comptabilite?${params.toString()}`, { credentials: "same-origin", cache: "no-store" });
        if (res.status === 401) {
          router.push("/login?next=%2Fdashboard");
          return;
        }
        if (!res.ok) {
          setComptabiliteError("Erreur serveur — réessaie.");
          setComptabilite(null);
        } else {
          const body = (await res.json()) as ComptabiliteData;
          comptabiliteCache.current.set(key, body);
          setComptabilite(body);
        }
      } catch {
        setComptabiliteError("Réseau indisponible.");
      } finally {
        if (!cancelled) setComptabiliteLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [vue, periodeFrom, periodeTo, comptabiliteReload, router]);

  // « Réessayer » : invalide le cache de la vue concernée et relance la requête.
  const retryScolarite = useCallback(() => {
    scolariteCache.current.delete(`${classe}|${statutScolarite}|${anneeScolaire}`);
    setScolariteReload((n) => n + 1);
  }, [classe, statutScolarite, anneeScolaire]);

  const retryComptabilite = useCallback(() => {
    comptabiliteCache.current.delete(`${periodeFrom}|${periodeTo}`);
    setComptabiliteReload((n) => n + 1);
  }, [periodeFrom, periodeTo]);

  // Réconcilie les données avec les autres appareils sans solliciter le réseau
  // lorsque l'onglet est en arrière-plan. Les caches financiers sont invalidés
  // même quand leur vue n'est pas ouverte.
  const lastAutomaticRefreshAt = useRef(0);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastAutomaticRefreshAt.current < 5_000) return;
      lastAutomaticRefreshAt.current = now;

      void load({ silent: true });
      scolariteCache.current.clear();
      comptabiliteCache.current.clear();
      if (vue === "scolarite") setScolariteReload((n) => n + 1);
      if (vue === "comptabilite") setComptabiliteReload((n) => n + 1);
    };

    const interval = window.setInterval(refresh, 45_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load, vue]);

  const exportUrl = useMemo(() => {
    const params = new URLSearchParams({ date });
    if (classe) params.set("classe", classe);
    if (cours) params.set("cours", cours);
    return `/api/dashboard/export?${params.toString()}`;
  }, [date, classe, cours]);

  const scolariteExportUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (classe) params.set("classe", classe);
    if (statutScolarite) params.set("statut", statutScolarite);
    if (anneeScolaire) params.set("annee_scolaire", anneeScolaire);
    const q = params.toString();
    return `/api/scolarite/export${q ? `?${q}` : ""}`;
  }, [classe, statutScolarite, anneeScolaire]);

  const comptabiliteExportUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (periodeFrom) params.set("from", periodeFrom);
    if (periodeTo) params.set("to", periodeTo);
    const q = params.toString();
    return `/api/comptabilite/export${q ? `?${q}` : ""}`;
  }, [periodeFrom, periodeTo]);

  const classeLabel = (id: string) => data?.classes.find((c) => c.id === id)?.nom ?? "—";
  const eleveParClasse = useMemo(
    () => (data?.eleves ?? []).filter((e) => !classe || e.classe_id === classe),
    [data, classe]
  );
  // Liste des absences : même règle que l'export CSV (cours terminé sans scan).
  const absences = useMemo(
    () =>
      data
        ? buildAbsences(
            { classes: data.classes, cours: data.cours_prevus, eleves: data.eleves },
            { date, now: { jour: todayConakry(), minutes: nowMinutesConakry() } }
          )
        : [],
    [data, date]
  );
  const dateLabel = dateLabelFormatter.format(new Date(`${date}T12:00:00Z`));
  const viewFilters = getDashboardFilters(vue);
  const isSelectedToday = date === todayConakry();
  const currentMinute = nowMinutesConakry();
  const currentCourses = isSelectedToday ? (data?.cours_prevus ?? []).filter((course) => {
    const start = Number(course.heure_debut.slice(0, 2)) * 60 + Number(course.heure_debut.slice(3, 5));
    const end = Number(course.heure_fin.slice(0, 2)) * 60 + Number(course.heure_fin.slice(3, 5));
    return currentMinute >= start && currentMinute <= end;
  }) : [];
  const upcomingCourses = isSelectedToday ? (data?.cours_prevus ?? [])
    .filter((course) => {
      const start = Number(course.heure_debut.slice(0, 2)) * 60 + Number(course.heure_debut.slice(3, 5));
      return start > currentMinute;
    })
    .sort((a, b) => a.heure_debut.localeCompare(b.heure_debut)) : [];

  useEffect(() => {
    if (vue !== "general" || !data) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/activity", { credentials: "same-origin", cache: "no-store" });
        const body = (await response.json()) as { events?: ActivityEvent[]; error?: string };
        if (!response.ok) throw new Error(body.error ?? "activite_indisponible");
        if (!cancelled) {
          setActivity(body.events ?? []);
          setActivityError("");
        }
      } catch {
        if (!cancelled) {
          setActivity([]);
          setActivityError("Journal d’activité indisponible. Vérifie que la migration VerifyCheck 2.0 est appliquée.");
        }
      }
    })();
    return () => { cancelled = true; };
  }, [vue, data]);

  const changementVue = useCallback((id: Vue) => {
    if (!isDashboardViewEnabled(id) || (isDeveloperView(id) && role !== "dev")) return;
    setVue(id);
    const nextFilters = getDashboardFilters(id);
    if (!nextFilters.includes("cours")) setCours("");
    if (!nextFilters.includes("date")) setDate(todayConakry());
    if (!nextFilters.includes("classe")) setClasse("");
  }, [role]);

  const toggleDeveloperDemo = useCallback(() => {
    setDemoMode((enabled) => !enabled);
    setDate(todayConakry());
    setClasse("");
    setCours("");
  }, []);

  return (
    <Shell vue={vue} role={role} onViewChange={changementVue}>
      <header className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>{PAGE_META[vue].title}</h1>
          <p className={styles.pageDescription}>
            {viewFilters.includes("date") && vue !== "general"
              ? `${PAGE_META[vue].description} · ${dateLabel}`
              : PAGE_META[vue].description}
          </p>
        </div>
      </header>

      {/* Filtres contextuels : seules les vues académiques concernées les affichent. */}
      {data && !loading && viewFilters.length > 0 && (
        <div className={styles.filters}>
          {viewFilters.includes("date") && (
            <label>
              <span>Date</span>
              <input
                type="date"
                value={date}
                max={todayConakry()}
                onChange={(e) => setDate(e.target.value)}
                aria-label="Date du suivi"
              />
            </label>
          )}
          {viewFilters.includes("classe") && (
            <label>
              <span>Classe</span>
              <select
                value={classe}
                onChange={(e) => { setClasse(e.target.value); setCours(""); }}
                aria-label="Filtrer par classe"
              >
                <option value="">Toutes les classes</option>
                {data.classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.nom}</option>
                ))}
              </select>
            </label>
          )}
          {viewFilters.includes("cours") && (
            <label>
              <span>Cours</span>
              <select
                value={cours}
                onChange={(e) => setCours(e.target.value)}
                aria-label="Filtrer par cours"
              >
                <option value="">Tous les cours</option>
                {data.cours_disponibles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"][c.jour_semaine]} · {c.nom} · {c.heure_debut.slice(0, 5)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {role === "dev" && (
            <label>
              <span>Jeu de données</span>
              <select
                value={demoMode ? "demo" : "production"}
                onChange={(e) => { setDemoMode(e.target.value === "demo"); setClasse(""); setCours(""); }}
                aria-label="Mode des données"
              >
                <option value="production">Données réelles</option>
                <option value="demo">Données de test (DEV)</option>
              </select>
            </label>
          )}
          <button
            type="button"
            className={styles.button}
            onClick={() => void load()}
            disabled={loading}
          >
            Actualiser
          </button>
        </div>
      )}

      {error && (
        <p className={styles.error} role="alert">
          {error}
          <button type="button" className={styles.buttonSmall} onClick={() => void load()}>
            Réessayer
          </button>
        </p>
      )}
      {loading && <p className={styles.loading}>Chargement des données réelles…</p>}

      {data && !loading && (
        <div className={styles.content}>
          {/* ---------------------------------------------- VUE GÉNÉRALE */}
          {vue === "general" && (
            <>
              <section className={styles.metricGrid} aria-label="Indicateurs de présence">
                <article className={`${styles.metricCard} ${styles.metricEffectif}`}>
                  <span className={styles.metricIcon} aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
                    </svg>
                  </span>
                  <div className={styles.metricBody}>
                    <span className={styles.metricLabel}>Cours en cours</span>
                    <strong className={styles.kpi}>{currentCourses.length}</strong>
                    <span className={styles.metricDetail}>selon l’heure locale de Conakry</span>
                  </div>
                </article>

                <article className={`${styles.metricCard} ${styles.metricPresence}`}>
                  <span className={styles.metricIcon} aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 5h16M4 12h16M4 19h9" /><path d="m16 17 2 2 4-4" />
                    </svg>
                  </span>
                  <div className={styles.metricBody}>
                    <span className={styles.metricLabel}>Prochains cours</span>
                    <strong className={styles.kpi}>{upcomingCourses.length}</strong>
                    <span className={styles.metricDetail}>{upcomingCourses[0] ? `Prochain : ${upcomingCourses[0].heure_debut.slice(0, 5)}` : "Aucun autre cours aujourd'hui"}</span>
                  </div>
                </article>

                <article className={`${styles.metricCard} ${styles.metricScans}`}>
                  <span className={styles.metricIcon} aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m5 12 4 4L19 6" /><circle cx="12" cy="12" r="10" />
                    </svg>
                  </span>
                  <div className={styles.metricBody}>
                    <span className={styles.metricLabel}>Présences enregistrées</span>
                    <strong className={styles.kpi}>{data.presences_enregistrees}</strong>
                    <span className={styles.metricDetail}>{data.scans} scan(s) serveur confirmé(s)</span>
                  </div>
                </article>

                <article className={`${styles.metricCard} ${styles.metricCourses}`}>
                  <span className={styles.metricIcon} aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="9" /><path d="M8 8l8 8m0-8-8 8" />
                    </svg>
                  </span>
                  <div className={styles.metricBody}>
                    <span className={styles.metricLabel}>Absences</span>
                    <strong className={styles.kpi}>{absences.length}</strong>
                    <span className={styles.metricDetail}>cours terminé ou saisie manuelle</span>
                  </div>
                </article>
              </section>

              {data.alerts.length > 0 && (
                <section className={styles.alertPanel} aria-labelledby="schedule-alerts-title">
                  <div className={styles.tablePanelHeader}>
                    <h2 id="schedule-alerts-title" className={styles.tablePanelTitle}>Alertes de planning</h2>
                    <span className={styles.alertCount}>{data.alerts.length} conflit(s) détecté(s)</span>
                  </div>
                  <div className={styles.alertList}>
                    {data.alerts.slice(0, 8).map((alert) => (
                      <div className={styles.alertItem} key={alert.id}>
                        <span className={styles.alertMark} aria-hidden="true">!</span>
                        <div>
                          <strong>{alert.course_name} · {alert.other_course_name}</strong>
                          <small>{["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"][alert.jour_semaine]} · {alert.conflict === "class" ? "Même classe" : alert.conflict === "teacher" ? "Même enseignant" : "Même salle"} · {alert.message}</small>
                        </div>
                      </div>
                    ))}
                    {data.alerts.length > 8 && <p className={styles.summaryLine}>8 premiers conflits affichés sur {data.alerts.length}. Consulte la gestion des cours pour les autres.</p>}
                  </div>
                </section>
              )}
              {!isSelectedToday && <p className={styles.summaryLine}>Le planning en temps réel est affiché uniquement pour la date du jour ; cette date historique reste consultable dans le registre.</p>}
              <div className={styles.scheduleGrid}>
                <section className={styles.tablePanel} aria-labelledby="current-courses-title">
                  <div className={styles.tablePanelHeader}>
                    <h2 id="current-courses-title" className={styles.tablePanelTitle}>Cours en cours</h2>
                    <span className={styles.metricDetail}>{currentCourses.length} session(s)</span>
                  </div>
                  <div className={styles.scheduleList}>
                    {currentCourses.map((course) => (
                      <div className={styles.scheduleItem} key={course.id}>
                        <div><strong>{course.nom}</strong><small>{classeLabel(course.classe_id)} · {course.salle ?? "Salle non renseignée"}</small></div>
                        <span>{course.heure_debut.slice(0, 5)}–{course.heure_fin.slice(0, 5)}</span>
                      </div>
                    ))}
                    {currentCourses.length === 0 && <p className={styles.empty}>Aucun cours en cours à cette heure.</p>}
                  </div>
                </section>
                <section className={styles.tablePanel} aria-labelledby="upcoming-courses-title">
                  <div className={styles.tablePanelHeader}>
                    <h2 id="upcoming-courses-title" className={styles.tablePanelTitle}>Prochains cours</h2>
                    <span className={styles.metricDetail}>{upcomingCourses.length} à venir</span>
                  </div>
                  <div className={styles.scheduleList}>
                    {upcomingCourses.slice(0, 5).map((course) => (
                      <div className={styles.scheduleItem} key={course.id}>
                        <div><strong>{course.nom}</strong><small>{classeLabel(course.classe_id)} · {course.salle ?? "Salle non renseignée"}</small></div>
                        <span>{course.heure_debut.slice(0, 5)}</span>
                      </div>
                    ))}
                    {upcomingCourses.length === 0 && <p className={styles.empty}>Aucun cours à venir aujourd’hui.</p>}
                  </div>
                </section>
              </div>

              <section className={styles.tablePanel} aria-labelledby="attendance-register-title">
                <div className={styles.tablePanelHeader}>
                  <h2 id="attendance-register-title" className={styles.tablePanelTitle}>
                    Registre de présence
                  </h2>
                  <a className={styles.buttonOutline} href={exportUrl}>
                    Exporter CSV
                  </a>
                </div>
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Classe</th>
                        <th>Cours</th>
                        <th>Salle</th>
                        <th>Horaire</th>
                        <th>Présents</th>
                        <th>Absents</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.cours_prevus.map((c) => {
                        const eleves = eleveParClasse.filter((e) => e.classe_id === c.classe_id);
                        const statuts = eleves.map((e) => statutEleve(e, c, date, nowConakry()));
                        const presents = statuts.filter((s) => s === "present").length;
                        const absents = statuts.filter((s) => s === "absent").length;
                        return (
                          <tr key={c.id}>
                            <td>{classeLabel(c.classe_id)}</td>
                            <td className={styles.courseCell}>{c.nom}</td>
                            <td>{c.salle ?? "—"}</td>
                            <td className={styles.num}>
                              {c.heure_debut.slice(0, 5)}–{c.heure_fin.slice(0, 5)}
                            </td>
                            <td>
                              <span className={`${styles.statePill} ${styles.statePresent}`}>
                                Présent ({presents})
                              </span>
                            </td>
                            <td>
                              <span className={`${styles.statePill} ${styles.stateAbsent}`}>
                                Absent ({absents})
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                      {data.cours_prevus.length === 0 && (
                        <tr>
                          <td colSpan={6} className={styles.empty}>
                            Aucun cours prévu pour ces filtres.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className={styles.tablePanel} aria-labelledby="recent-activity-title">
                <div className={styles.tablePanelHeader}>
                  <h2 id="recent-activity-title" className={styles.tablePanelTitle}>Activité récente</h2>
                  {role === "dev" && <button className={styles.buttonOutline} type="button" onClick={() => changementVue("journal")}>Journal complet</button>}
                </div>
                {activityError ? <p className={styles.error}>{activityError}</p> : (
                  <div className={styles.scheduleList}>
                    {activity.map((event) => (
                      <div className={styles.scheduleItem} key={event.id}>
                        <div>
                          <strong>{event.action} · {event.entity_table}</strong>
                          <small>{event.actor_role ?? "Système"} · {event.entity_id ?? "Élément sans identifiant"}</small>
                        </div>
                        <span>{new Intl.DateTimeFormat("fr-FR", { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(event.created_at))}</span>
                      </div>
                    ))}
                    {activity.length === 0 && <p className={styles.empty}>Aucune opération récente.</p>}
                  </div>
                )}
              </section>

              <div className={styles.actionsRow}>
                <button className={styles.buttonOutline} onClick={() => window.print()}>
                  Imprimer le registre
                </button>
              </div>
            </>
          )}

          {/* ----------------------------------------------- ABSENCES */}
          {vue === "absences" && (
            <>
              <div className={styles.actionsRow}>
                <a className={styles.button} href={exportUrl}>
                  Exporter en CSV
                </a>
                <button className={styles.buttonOutline} onClick={() => window.print()}>
                  Imprimer la liste
                </button>
              </div>

              <h2 className={styles.printTitle}>
                Liste des absences — {dateLabel}
                {classeNom ? ` · ${classeNom}` : ""}
              </h2>
              <p className={styles.summaryLine}>
                <strong>{absences.length}</strong> absence{absences.length > 1 ? "s" : ""} ·{" "}
                {data.cours_prevus.length} cours prévu{data.cours_prevus.length > 1 ? "s" : ""} ·
                cours terminé sans scan
              </p>

              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Élève</th>
                    <th>Classe</th>
                    <th>Cours</th>
                    <th>Horaire</th>
                    <th>Salle</th>
                  </tr>
                </thead>
                <tbody>
                  {absences.map((a) => (
                    <tr key={`${a.eleve_id}|${a.cours_id}`}>
                      <td>{a.eleve}</td>
                      <td>{a.classe}</td>
                      <td>{a.cours}</td>
                      <td className={styles.num}>
                        {a.heure_debut.slice(0, 5)}
                        {a.heure_fin ? `–${a.heure_fin.slice(0, 5)}` : ""}
                      </td>
                      <td>{a.salle ?? "—"}</td>
                    </tr>
                  ))}
                  {absences.length === 0 && (
                    <tr>
                      <td colSpan={5} className={styles.empty}>
                        Aucune absence déclarée pour ces filtres.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </>
          )}

          {/* ------------------------------------------------ CLASSES */}
          {vue === "classes" && (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Classe</th>
                  <th>Élèves</th>
                  <th>Présents aujourd’hui</th>
                  <th>Cours prévus</th>
                </tr>
              </thead>
              <tbody>
                {data.classes.map((c) => {
                  const eleves = data.eleves.filter((e) => e.classe_id === c.id);
                  const coursClasse = data.cours_prevus.filter((k) => k.classe_id === c.id);
                  const presents = eleves.filter((e) =>
                    coursClasse.some((k) => e.presences.some((p) => p.course_id === k.id))
                  ).length;
                  return (
                    <tr key={c.id}>
                      <td>{c.nom}</td>
                      <td className={styles.num}>{eleves.length}</td>
                      <td className={styles.num}>{presents}</td>
                      <td className={styles.num}>{coursClasse.length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {/* -------------------------------------------------- COURS */}
          {vue === "cours" && (
            <>
              <p className={styles.summaryLine}>
                Planning hebdomadaire · {data.cours_semaine.length} cours
                {classeNom ? " · " + classeNom : ""}
              </p>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Jour</th>
                    <th>Cours</th>
                    <th>Classe</th>
                    <th>Heure</th>
                    <th>Salle</th>
                    <th>Présents le {dateLabel}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.cours_semaine.map((c) => {
                    const eleves = data.eleves.filter((e) => e.classe_id === c.classe_id);
                    const presents = eleves.filter((e) => e.presences.some((p) => p.course_id === c.id));
                    const isSelectedDay = c.jour_semaine === data.jour_semaine;
                    return (
                      <tr key={c.id}>
                        <td>{["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"][c.jour_semaine]}</td>
                        <td>{c.nom}</td>
                        <td>{classeLabel(c.classe_id)}</td>
                        <td className={styles.num}>
                          {c.heure_debut.slice(0, 5)}–{c.heure_fin.slice(0, 5)}
                        </td>
                        <td>{c.salle ?? "—"}</td>
                        <td className={styles.num}>{isSelectedDay ? presents.length + "/" + eleves.length : "—"}</td>
                      </tr>
                    );
                  })}
                  {data.cours_semaine.length === 0 && (
                    <tr>
                      <td colSpan={6} className={styles.empty}>
                        Aucun cours programmé pour ces filtres.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </>
          )}

          {/* -------------------------------------------------- ÉLÈVES */}
          {vue === "eleves" && (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Élève</th>
                  <th>Classe</th>
                  <th>Code carte</th>
                  <th>Scans</th>
                  <th>Historique</th>
                </tr>
              </thead>
              <tbody>
                {eleveParClasse.map((e) => {
                  const history = data.cours_prevus
                    .filter((c) => c.classe_id === e.classe_id)
                    .map((c) => ({
                      cours: c,
                      statut: statutEleve(e, c, date, nowConakry()),
                      presence: e.presences.find((p) => p.course_id === c.id),
                    }));
                  // Build Supabase Storage public URL if photo_url exists
                  const photoUrl = studentPhotoSrc(e.photo_url, process.env.NEXT_PUBLIC_SUPABASE_URL);
                  return (
                    <tr key={e.id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div className={styles.studentAvatar}>
                            {photoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element -- Runtime Supabase Storage URL.
                              <img
                                src={photoUrl}
                                alt={`${e.nom}`}
                                className={styles.studentAvatarImage}
                                onLoad={(ev) => { ev.currentTarget.classList.add(styles.loaded); }}
                                onError={(ev) => { ev.currentTarget.style.display = 'none'; }}
                              />
                            ) : null}
                            <div className={styles.studentAvatarFallback}>
                              {e.nom.charAt(0).toUpperCase()}
                            </div>
                          </div>
                          <span>{e.nom}</span>
                        </div>
                      </td>
                      <td>{classeLabel(e.classe_id)}</td>
                      <td className={styles.code}>{e.code_qr}</td>
                      <td className={styles.num}>{e.scans}</td>
                      <td>
                        {history.length === 0 ? (
                          <span className={styles.empty}>Aucun cours prévu.</span>
                        ) : (
                          history.map(({ cours: c, statut, presence }) => (
                            <span key={`${e.id}-${c.id}`} className={statutClass(statut)}>
                              {c.nom}
                              {presence
                                ? ` · Présent · ${formatPresenceAt(presence.scanned_at)}`
                                : ` · ${STATUT_LABEL[statut]}`}
                            </span>
                          ))
                        )}
                      </td>
                    </tr>
                  );
                })}
                {eleveParClasse.length === 0 && (
                  <tr>
                    <td colSpan={5} className={styles.empty}>
                      Aucun élève pour ce filtre.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {/* -------------------------------------------------- CARTES */}
          {vue === "cartes" && (
            <CartesQR eleves={eleveParClasse} classeLabel={classeLabel} classeNom={classeNom} />
          )}

          {vue === "gestion-eleves" && (
            <StudentsManager key={demoMode ? "demo" : "real"} demoMode={demoMode} classes={data.classes} onChanged={() => void load()} />
          )}
          {vue === "gestion-cours" && (
            <CoursesManager key={demoMode ? "demo" : "real"} demoMode={demoMode} classes={data.classes} onChanged={() => void load()} />
          )}
          {vue === "enseignants" && (
            <TeachersManager key={demoMode ? "demo" : "real"} demoMode={demoMode} classes={data.classes} onChanged={() => void load()} />
          )}
          {vue === "presences" && (
            <AttendanceManager key={demoMode ? "demo" : "real"} demoMode={demoMode} classes={data.classes} onChanged={() => void load()} />
          )}


          {/* ---------------------------------------------- SCOLARITÉ */}
          {vue === "scolarite" && (
            <>
              <ScolariteWorkspace
                classes={data.classes}
                students={data.eleves.map((student) => ({ id: student.id, nom: student.nom, classe_id: student.classe_id }))}
                selectedClassId={classe}
                schoolYear={anneeScolaire}
                onSchoolYearChange={setAnneeScolaire}
                onChanged={retryScolarite}
              />
              <div className={styles.actionsRow}>
                <div className={styles.inlineFilter}>
                  <span>Statut</span>
                  <select
                    value={statutScolarite}
                    onChange={(e) => setStatutScolarite(e.target.value as "" | StatutFrais)}
                  >
                    <option value="">Tous</option>
                    <option value="impaye">Impayés</option>
                    <option value="partiel">Partiels</option>
                    <option value="regle">Réglés</option>
                    <option value="sans-frais">Sans frais</option>
                  </select>
                </div>
                <a className={styles.button} href={scolariteExportUrl}>
                  Exporter en CSV
                </a>
                <button className={styles.buttonOutline} onClick={() => window.print()}>
                  Imprimer
                </button>
              </div>

              {scolariteError && (
                <p className={styles.error} role="alert">
                  {scolariteError}
                  <button type="button" className={styles.buttonSmall} onClick={retryScolarite}>
                    Réessayer
                  </button>
                </p>
              )}
              {scolariteLoading && <p className={styles.loading}>Chargement de la scolarité…</p>}

              {scolarite && !scolariteLoading && (
                <>
                  <section className={styles.resume}>
                    <div>
                      <span className={styles.kpi}>{formatGnf(scolarite.totaux.attendu_gnf)}</span>
                      <span className={styles.kpiLabel}>attendu</span>
                    </div>
                    <div>
                      <span className={styles.kpi}>{formatGnf(scolarite.totaux.regle_gnf)}</span>
                      <span className={styles.kpiLabel}>réglé</span>
                    </div>
                    <div>
                      <span className={styles.kpi}>{formatGnf(scolarite.totaux.solde_gnf)}</span>
                      <span className={styles.kpiLabel}>solde dû</span>
                    </div>
                    <div>
                      <span className={styles.kpi}>{Math.round(scolarite.totaux.taux * 100)} %</span>
                      <span className={styles.kpiLabel}>recouvrement</span>
                    </div>
                  </section>

                  <h2 className={styles.printTitle}>
                    Frais de scolarité{classeNom ? ` — ${classeNom}` : ""}
                  </h2>

                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Élève</th>
                        <th>Classe</th>
                        <th>Attendu</th>
                        <th>Réglé</th>
                        <th>Solde</th>
                        <th>Statut</th>
                      </tr>
                    </thead>
                    <tbody>
                      {scolarite.lignes.map((l) => {
                        // Build Supabase Storage public URL if photo_url exists
                        const photoUrl = studentPhotoSrc(l.photo_url, process.env.NEXT_PUBLIC_SUPABASE_URL);
                        return (
                          <tr key={l.eleve_id}>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div className={styles.studentAvatar}>
                                  {photoUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element -- Runtime Supabase Storage URL.
                                    <img
                                      src={photoUrl}
                                      alt={`${l.eleve}`}
                                      className={styles.studentAvatarImage}
                                      onLoad={(ev) => { ev.currentTarget.classList.add(styles.loaded); }}
                                      onError={(ev) => { ev.currentTarget.style.display = 'none'; }}
                                    />
                                  ) : null}
                                  <div className={styles.studentAvatarFallback}>
                                    {l.eleve.charAt(0).toUpperCase()}
                                  </div>
                                </div>
                                <span>{l.eleve}</span>
                              </div>
                            </td>
                            <td>{l.classe}</td>
                            <td className={styles.num}>{formatGnf(l.attendu_gnf)}</td>
                            <td className={styles.num}>{formatGnf(l.regle_gnf)}</td>
                            <td className={styles.num}>{formatGnf(l.solde_gnf)}</td>
                            <td>
                              <span className={statutFraisClass(l.statut)}>
                                {STATUT_FRAIS_LABEL[l.statut]}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                      {scolarite.lignes.length === 0 && (
                        <tr>
                          <td colSpan={6} className={styles.empty}>
                            Aucun élève pour ces filtres.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </>
              )}
            </>
          )}

          {/* ------------------------------------------- COMPTABILITÉ */}
          {vue === "comptabilite" && (
            <>
              <ComptabiliteWorkspace onChanged={retryComptabilite} />
              <div className={styles.actionsRow}>
                <div className={styles.inlineFilter}>
                  <span>Du</span>
                  <input
                    type="date"
                    value={periodeFrom}
                    max={periodeTo || undefined}
                    onChange={(e) => setPeriodeFrom(e.target.value)}
                  />
                </div>
                <div className={styles.inlineFilter}>
                  <span>Au</span>
                  <input
                    type="date"
                    value={periodeTo}
                    min={periodeFrom || undefined}
                    onChange={(e) => setPeriodeTo(e.target.value)}
                  />
                </div>
                <a className={styles.button} href={comptabiliteExportUrl}>
                  Exporter en CSV
                </a>
                <button className={styles.buttonOutline} onClick={() => window.print()}>
                  Imprimer
                </button>
              </div>

              {comptabiliteError && (
                <p className={styles.error} role="alert">
                  {comptabiliteError}
                  <button type="button" className={styles.buttonSmall} onClick={retryComptabilite}>
                    Réessayer
                  </button>
                </p>
              )}
              {comptabiliteLoading && <p className={styles.loading}>Chargement de la comptabilité…</p>}

              {comptabilite && !comptabiliteLoading && (
                <>
                  <section className={styles.resume}>
                    <div>
                      <span className={styles.kpi}>{formatGnf(comptabilite.totaux.recettes_gnf)}</span>
                      <span className={styles.kpiLabel}>recettes</span>
                    </div>
                    <div>
                      <span className={styles.kpi}>{formatGnf(comptabilite.totaux.depenses_gnf)}</span>
                      <span className={styles.kpiLabel}>dépenses</span>
                    </div>
                    <div>
                      <span className={styles.kpi}>{formatGnf(comptabilite.totaux.solde_gnf)}</span>
                      <span className={styles.kpiLabel}>{libelleSolde(comptabilite.totaux.solde_gnf)}</span>
                    </div>
                    <div>
                      <span className={styles.kpi}>{comptabilite.totaux.nb_ecritures}</span>
                      <span className={styles.kpiLabel}>écritures</span>
                    </div>
                  </section>

                  <h2 className={styles.printTitle}>
                    Grand livre{periodeFrom || periodeTo
                      ? ` — ${periodeFrom || "début"} → ${periodeTo || "aujourd’hui"}`
                      : ""
                    }
                  </h2>

                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Type</th>
                        <th>Libellé</th>
                        <th>Catégorie</th>
                        <th>Montant</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comptabilite.ecritures.map((e) => (
                        <tr key={e.id}>
                          <td className={styles.num}>{e.date}</td>
                          <td>{e.type === "recette" ? "Recette" : "Dépense"}</td>
                          <td>{e.libelle}</td>
                          <td>{e.categorie ? (CATEGORIE_LABEL[e.categorie] ?? e.categorie) : "—"}</td>
                          <td className={styles.num}>{formatGnf(e.montant_gnf)}</td>
                        </tr>
                      ))}
                      {comptabilite.ecritures.length === 0 && (
                        <tr>
                          <td colSpan={5} className={styles.empty}>
                            Aucune écriture pour cette période.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>

                  {comptabilite.par_categorie.length > 0 && (
                    <>
                      <h2 className={styles.printTitle}>Dépenses par catégorie</h2>
                      <table className={styles.table}>
                        <thead>
                          <tr>
                            <th>Catégorie</th>
                            <th>Montant</th>
                          </tr>
                        </thead>
                        <tbody>
                          {comptabilite.par_categorie.map((c) => (
                            <tr key={c.categorie}>
                              <td>{CATEGORIE_LABEL[c.categorie] ?? c.categorie}</td>
                              <td className={styles.num}>{formatGnf(c.montant_gnf)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}

      {role === "dev" && isDeveloperView(vue) && (
        <div className={styles.content}>
          {vue === "developpeur" && <DeveloperWorkspace onNavigate={changementVue} />}
          {vue === "utilisateurs" && <UsersManager /> }
          {vue === "jeux-test" && <DemoDataManager demoMode={demoMode} onToggleDemo={toggleDeveloperDemo} />}
          {vue === "journal" && <AuditManager />}
          {vue === "parametres" && <DeveloperSettings />}
        </div>
      )}
      {vue === "securite" && (
        <div className={styles.content}>
          <PasswordManager />
        </div>
      )}
    </Shell>
  );
}

/* ------------------------------------------------------------ Cartes QR */

function CartesQR({
  eleves,
  classeLabel,
  classeNom,
}: {
  eleves: Eleve[];
  classeLabel: (id: string) => string;
  classeNom: string;
}) {
  // QR générés côté serveur (`GET /api/cartes/qr`, lib `qrcode` hors bundle client).
  // Même origine : les cookies de session admin accompagnent les images.
  return (
    <section>
      <p className={styles.actionsRow}>
        <button className={styles.buttonOutline} onClick={() => window.print()}>
          Imprimer la planche ({eleves.length} cartes)
        </button>
      </p>
      <h2 className={styles.printTitle}>
        {classeNom ? `Cartes — ${classeNom}` : "Cartes — toutes les classes"}
      </h2>
      <div className={styles.cards}>
        {eleves.map((e) => {
          // Build Supabase Storage public URL if photo_url exists
          const photoUrl = studentPhotoSrc(e.photo_url, process.env.NEXT_PUBLIC_SUPABASE_URL);
          return (
            <article key={e.id} className={styles.card}>
              <div className={styles.cardHead}>
                <span className={styles.cardBrand}>VerifyCheck</span>
                <span className={styles.cardClasse}>{classeLabel(e.classe_id)}</span>
              </div>
              <div className={styles.cardBody}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                  <div className={`${styles.studentAvatar} ${styles.studentAvatarLarge}`}>
                    {photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- Runtime Supabase Storage URL.
                      <img
                        src={photoUrl}
                        alt={`${e.nom}`}
                        className={styles.studentAvatarImage}
                        onLoad={(ev) => { ev.currentTarget.classList.add(styles.loaded); }}
                        onError={(ev) => { ev.currentTarget.style.display = 'none'; }}
                      />
                    ) : null}
                    <div className={styles.studentAvatarFallback}>
                      {e.nom.charAt(0).toUpperCase()}
                    </div>
                  </div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/cartes/qr?code=${encodeURIComponent(e.code_qr)}`}
                    alt={`QR de ${e.nom}`}
                    width={110}
                    height={110}
                  />
                </div>
                <div style={{ textAlign: 'center', marginTop: '8px' }}>
                  <div className={styles.cardNom}>{e.nom}</div>
                  <div className={styles.cardCode}>{e.code_qr}</div>
                </div>
              </div>
            </article>
          );
        })}
        {eleves.length === 0 && <p className={styles.empty}>Aucun élève pour ce filtre.</p>}
      </div>
    </section>
  );
}
