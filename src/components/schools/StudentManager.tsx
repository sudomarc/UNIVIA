"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { readListCache, writeListCache } from "@/components/schools/listCache";
import StudentPanel from "@/components/schools/StudentPanel";
import type { StudentCommandSegment } from "@/lib/command-palette";

type ClassItem = { id: string; nom: string };
type Student = {
  id: string;
  nom: string;
  prenom: string | null;
  code_qr: string;
  matricule: string | null;
  classe_id: string;
  email?: string | null;
  telephone?: string | null;
  archived_at?: string | null;
  created_at: string;
};
type StatusFilter = "active" | "archived";

const PAGE_SIZE = 25;

async function requestJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (body as { error?: string }).error ?? "erreur";
    const labels: Record<string, string> = {
      classe_invalide: "La classe sélectionnée n'appartient pas à cet établissement.",
      champs_invalides: "Vérifiez les champs saisis.",
      identifiant_duplique: "Un identifiant généré existe déjà. Réessayez.",
      creation_impossible: "La fiche élève n'a pas pu être créée.",
      parametre_invalide: "La recherche contient des caractères non autorisés.",
      pagination_invalide: "La page demandée est invalide.",
      permission_scolarite_requise: "Votre rôle ne permet pas de consulter ces dossiers.",
      trop_de_requetes: "Trop de demandes. Réessayez dans une minute.",
      erreur_base: "Les dossiers ne sont pas disponibles pour le moment.",
    };
    throw new Error(labels[code] ?? "Une erreur est survenue. Vérifiez les informations et réessayez.");
  }
  return body as T;
}

export default function StudentManager({
  slug,
  classes,
  notesAvailable,
}: {
  slug: string;
  classes: ClassItem[];
  /** Faux en pilote (module notes gelé) : pas de segment Notes. */
  notesAvailable?: boolean;
}) {
  const showNotes =
    notesAvailable ?? process.env.NEXT_PUBLIC_UNIVIA_PILOT_MODE === "off";
  const [students, setStudents] = useState<Student[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [nom, setNom] = useState("");
  const [prenom, setPrenom] = useState("");
  const [classeId, setClasseId] = useState("");
  const [email, setEmail] = useState("");
  const [telephone, setTelephone] = useState("");
  const [query, setQuery] = useState("");
  const [classFilter, setClassFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [panelSegment, setPanelSegment] = useState<StudentCommandSegment>("scolarite");
  const [showFilters, setShowFilters] = useState(false);

  const className = useMemo(() => new Map(classes.map((item) => [item.id, item.nom])), [classes]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const fetchPage = useCallback(async (targetPage: number) => {
    const params = new URLSearchParams({
      page: String(targetPage),
      perPage: String(PAGE_SIZE),
    });
    if (query.trim()) params.set("q", query.trim());
    if (classFilter !== "all") params.set("classe", classFilter);
    if (statusFilter === "archived") params.set("archived", "1");
    const key = `students:${slug}:${params.toString()}`;
    const result = await requestJson<{ students: Student[]; total: number; page: number }>(
      await fetch(`/api/schools/${encodeURIComponent(slug)}/students?${params.toString()}`, {
        credentials: "same-origin",
        cache: "no-store",
      })
    );
    writeListCache(key, result);
    return { key, result };
  }, [slug, query, classFilter, statusFilter]);

  const load = useCallback(async () => {
    // Affichage immédiat depuis le cache, revalidation en arrière-plan.
    const params = new URLSearchParams({ page: String(page), perPage: String(PAGE_SIZE) });
    if (query.trim()) params.set("q", query.trim());
    if (classFilter !== "all") params.set("classe", classFilter);
    if (statusFilter === "archived") params.set("archived", "1");
    const cached = readListCache<{ students: Student[]; total: number }>(`students:${slug}:${params.toString()}`);
    if (cached) {
      setStudents(cached.students);
      setTotal(cached.total);
    }
    setLoading(true);
    setError("");
    try {
      const { result } = await fetchPage(page);
      setStudents(result.students);
      setTotal(result.total);
      // Prefetch de la page suivante : le clic « Suivant » est instantané.
      if (page * PAGE_SIZE < result.total) void fetchPage(page + 1).catch(() => undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de charger les dossiers.");
    } finally {
      setLoading(false);
    }
  }, [slug, page, query, classFilter, statusFilter, fetchPage]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 180);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function rotateQr(studentId: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await requestJson(await fetch(
        `/api/schools/${encodeURIComponent(slug)}/students/${encodeURIComponent(studentId)}/qr/rotate`,
        { method: "POST", credentials: "same-origin" }
      ));
      setNotice("QR renouvelé. L’ancien jeton est révoqué.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le QR n’a pas pu être renouvelé.");
    } finally {
      setBusy(false);
    }
  }

  async function createStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await requestJson(await fetch(`/api/schools/${encodeURIComponent(slug)}/students`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom,
          prenom: prenom || null,
          classe_id: classeId,
          email: email || null,
          telephone: telephone || null,
        }),
      }));
      setNom("");
      setPrenom("");
      setEmail("");
      setTelephone("");
      setPage(1);
      setQuery("");
      setStatusFilter("active");
      setShowCreateForm(false);
      setNotice("Fiche étudiant créée.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La création a échoué.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.manager} aria-label="Gestion des étudiants">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Étudiants</h2>
          <p className={styles.lead}>{total.toLocaleString("fr-FR")} dossier{total > 1 ? "s" : ""}</p>
        </div>
        <div className={styles.headerActions}>
          <ActionMenu label="Plus d'actions" items={[{ label: "Actualiser", disabled: loading, onSelect: () => void load() }]} />
          <button className={styles.button} type="button" onClick={() => setShowCreateForm(true)}>
            + Nouvel étudiant
          </button>
        </div>
      </div>
      <Modal isOpen={showCreateForm} onClose={() => setShowCreateForm(false)} title="Nouvel étudiant" size="md">
        <form onSubmit={createStudent} className={styles.manager}>
          <div className={styles.formGrid}>
            <label className={styles.field}>Nom *
              <input className={styles.input} required minLength={1} maxLength={100} value={nom} onChange={(event) => setNom(event.target.value)} />
            </label>
            <label className={styles.field}>Prénom
              <input className={styles.input} maxLength={100} value={prenom} onChange={(event) => setPrenom(event.target.value)} />
            </label>
            <label className={styles.field}>Classe *
              <select className={styles.select} required value={classeId} onChange={(event) => setClasseId(event.target.value)}>
                <option value="">Choisir une classe</option>
                {classes.map((item) => <option key={item.id} value={item.id}>{item.nom}</option>)}
              </select>
            </label>
            <label className={styles.field}>E-mail (facultatif)
              <input className={styles.input} type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <label className={styles.field}>Téléphone (facultatif)
              <input className={styles.input} maxLength={32} value={telephone} onChange={(event) => setTelephone(event.target.value)} />
            </label>
          </div>
          <div className={styles.actions}>
            <button className={styles.buttonSecondary} type="button" onClick={() => setShowCreateForm(false)}>Annuler</button>
            <button className={styles.button} type="submit" disabled={busy || !classeId}>
              {busy ? "Création…" : "Ajouter"}
            </button>
          </div>
        </form>
      </Modal>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {notice ? <p className={styles.success} role="status">{notice}</p> : null}

        <div className={styles.toolbar}>
          <label className={styles.searchBar}>
            <span className={styles.hint} hidden>Rechercher</span>
            <input
              className={styles.input}
              value={query}
              onChange={(event) => { setQuery(event.target.value); setPage(1); }}
              placeholder="Rechercher un nom, un matricule…" aria-label="Rechercher un étudiant"
            />
          </label>
          <button className={styles.buttonSecondary} type="button" aria-expanded={showFilters} onClick={() => setShowFilters((value) => !value)}>
            Filtres
          </button>
          {showFilters ? (
          <>
          <label className={styles.field}>
            Classe
            <select className={styles.select} value={classFilter} onChange={(event) => { setClassFilter(event.target.value); setPage(1); }}>
              <option value="all">Toutes les classes</option>
              {classes.map((item) => <option key={item.id} value={item.id}>{item.nom}</option>)}
            </select>
          </label>
          <label className={styles.field}>
            Statut
            <select className={styles.select} value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value as StatusFilter); setPage(1); }}>
              <option value="active">Actifs</option>
              <option value="archived">Archivés</option>
            </select>
          </label>
          </>
          ) : null}
        </div>

        <div className={styles.panel}><div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Étudiant</th><th>Classe</th><th>Matricule</th><th>Contact</th><th>État</th><th>QR</th></tr></thead>
            <tbody>
              {students.map((student) => {
                const fullName = [student.prenom, student.nom].filter(Boolean).join(" ");
                const initials = [student.prenom?.[0], student.nom[0]].filter(Boolean).join("").toUpperCase();
                return (
                  <tr key={student.id}>
                    <td>
                      <button
                        type="button"
                        className={styles.listRowButton}
                        aria-label={`Ouvrir la fiche de ${fullName}`}
                        onClick={() => { setPanelSegment("scolarite"); setSelectedStudent(student); }}
                      >
                        <span className={styles.studentIdentity}>
                          <span className={styles.studentInitials}>{initials}</span>
                          <span><strong className={styles.name}>{fullName}</strong></span>
                        </span>
                      </button>
                    </td>
                    <td>{className.get(student.classe_id) ?? "—"}</td>
                    <td><span className={styles.muted}>{student.matricule ?? "À attribuer"}</span></td>
                    <td>{student.telephone ?? student.email ?? "—"}</td>
                    <td><span className={statusFilter === "archived" ? styles.status : styles.statusSuccess}>{statusFilter === "archived" ? "Archivé" : "Actif"}</span></td>
                    <td>{statusFilter === "active" ? (
                      <ActionMenu
                        label={"Actions pour " + fullName}
                        items={[
                          { label: "Ouvrir la fiche", onSelect: () => { setPanelSegment("scolarite"); setSelectedStudent(student); } },
                          { label: "Renouveler le QR", disabled: busy, onSelect: () => void rotateQr(student.id) },
                        ]}
                      />
                    ) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!loading && !students.length ? (
          <EmptyState
            title={query || classFilter !== "all" ? "Aucun résultat" : "Aucun étudiant"}
            description={query || classFilter !== "all" ? "Essayez un autre nom ou retirez les filtres." : "Ajoutez le premier étudiant de l'établissement."}
            action={query || classFilter !== "all"
              ? <button className={styles.buttonSecondary} type="button" onClick={() => { setQuery(""); setClassFilter("all"); setPage(1); }}>Effacer la recherche</button>
              : <button className={styles.button} type="button" onClick={() => setShowCreateForm(true)}>+ Nouvel étudiant</button>}
          />
        ) : null}
        </div>
        {loading && !students.length ? (
          <div className={styles.panel} aria-hidden="true"><div className={styles.skeletonList}>
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
            ))}
          </div></div>
        ) : null}
        {selectedStudent ? (
          <StudentPanel
            slug={slug}
            student={selectedStudent}
            classLabel={className.get(selectedStudent.classe_id) ?? "Classe inconnue"}
            segment={panelSegment}
            onSegmentChange={setPanelSegment}
            onClose={() => setSelectedStudent(null)}
            notesAvailable={showNotes}
            menuItems={
              statusFilter === "active"
                ? [{ label: "Renouveler le QR", disabled: busy, onSelect: () => void rotateQr(selectedStudent.id) }]
                : []
            }
          />
        ) : null}
        <div className={styles.pagination}>
          <span className={styles.hint}>Page {page} sur {totalPages}</span>
          <div className={styles.actions}>
            <button className={styles.buttonSecondary} type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1 || loading}>Précédent</button>
            <button className={styles.buttonSecondary} type="button" onClick={() => setPage((value) => Math.min(totalPages, value + 1))} disabled={page >= totalPages || loading}>Suivant</button>
          </div>
        </div>
    </section>
  );
}
