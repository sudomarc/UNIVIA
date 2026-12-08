"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import styles from "@/components/dashboard/Management.module.css";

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
  photo_url?: string | null;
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
      identifiant_duplice: "Un identifiant généré existe déjà. Réessayez.",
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

export default function QrWorkspace({ slug, classes }: { slug: string; classes: ClassItem[] }) {
  const [students, setStudents] = useState<Student[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [classFilter, setClassFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState("");
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createForm, setCreateForm] = useState({ nom: "", prenom: "", classe_id: "", email: "", telephone: "" });
  const [createBusy, setCreateBusy] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");

  const className = useMemo(() => new Map(classes.map((item) => [item.id, item.nom])), [classes]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const visibleStudents = students;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        perPage: String(PAGE_SIZE),
      });
      if (query.trim()) params.set("q", query.trim());
      if (classFilter !== "all") params.set("classe", classFilter);
      if (statusFilter === "archived") params.set("archived", "1");

      const result = await requestJson<{ students: Student[]; total: number; page: number }>(
        await fetch(`/api/schools/${encodeURIComponent(slug)}/students?${params.toString()}`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setStudents(result.students);
      setTotal(result.total);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de charger les dossiers.");
    } finally {
      setLoading(false);
    }
  }, [slug, page, query, classFilter, statusFilter]);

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
      setNotice("QR renouvelé. L'ancien jeton est révoqué.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le QR n'a pas pu être renouvelé.");
    } finally {
      setBusy(false);
    }
  }

  async function openStudentModal(student: Student) {
    setSelectedStudent(student);
    setModalError("");
    setModalLoading(true);
    try {
      const response = await fetch(`/api/schools/${encodeURIComponent(slug)}/students/${encodeURIComponent(student.id)}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error ?? "Impossible de charger les détails de l'élève.");
      }
      const data = await response.json();
      setSelectedStudent(data.student);
    } catch (cause) {
      setModalError(cause instanceof Error ? cause.message : "Impossible de charger les détails.");
    } finally {
      setModalLoading(false);
    }
  }

  function closeStudentModal() {
    setSelectedStudent(null);
    setModalError("");
  }

  async function handleRotateQrInModal() {
    if (!selectedStudent || busy) return;
    setBusy(true);
    setModalError("");
    try {
      await requestJson(await fetch(
        `/api/schools/${encodeURIComponent(slug)}/students/${encodeURIComponent(selectedStudent.id)}/qr/rotate`,
        { method: "POST", credentials: "same-origin" }
      ));
      setNotice("QR renouvelé. L'ancien jeton est révoqué.");
      await load();
      await openStudentModal(selectedStudent);
    } catch (cause) {
      setModalError(cause instanceof Error ? cause.message : "Le QR n'a pas pu être renouvelé.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateStudent(changes: Partial<Student>) {
    if (!selectedStudent || busy) return;
    setBusy(true);
    setModalError("");
    try {
      await requestJson(await fetch(
        `/api/schools/${encodeURIComponent(slug)}/students/${encodeURIComponent(selectedStudent.id)}`,
        { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(changes) }
      ));
      setNotice("Fiche élève mise à jour.");
      await load();
      await openStudentModal(selectedStudent);
    } catch (cause) {
      setModalError(cause instanceof Error ? cause.message : "La modification a échoué.");
    } finally {
      setBusy(false);
    }
  }

  async function handleArchiveStudent(student: Student) {
    const action = student.archived_at ? "réactiver" : "archiver";
    if (!window.confirm(`Confirmer : ${action} ${student.nom} ? Les historiques sont conservés.`)) return;
    setBusy(true);
    setError("");
    try {
      await requestJson(await fetch(
        `/api/schools/${encodeURIComponent(slug)}/students/${encodeURIComponent(student.id)}`,
        { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ archived: !student.archived_at }) }
      ));
      setNotice(action === "archiver" ? "Élève archivé." : "Élève réactivé.");
      await load();
      if (selectedStudent?.id === student.id) closeStudentModal();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "L'opération a échoué.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteStudent(student: Student) {
    const confirmed = window.confirm(
      `SUPPRESSION DÉFINITIVE\n\n${student.nom} sera supprimé. Ses présences et ses règlements liés peuvent également être supprimés par les contraintes de base. Cette opération est irréversible.\n\nContinuer ?`
    );
    if (!confirmed) return;
    setBusy(true);
    setError("");
    try {
      await requestJson(await fetch(
        `/api/schools/${encodeURIComponent(slug)}/students/${encodeURIComponent(student.id)}`,
        { method: "DELETE", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmation: "SUPPRIMER DEFINITIVEMENT" }) }
      ));
      setNotice("Élève et données liées supprimés définitivement.");
      await load();
      if (selectedStudent?.id === student.id) closeStudentModal();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La suppression a échoué.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!createForm.nom || !createForm.classe_id) return;
    setCreateBusy(true);
    setError("");
    setNotice("");
    try {
      await requestJson(await fetch(`/api/schools/${encodeURIComponent(slug)}/students`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom: createForm.nom,
          prenom: createForm.prenom || null,
          classe_id: createForm.classe_id,
          email: createForm.email || null,
          telephone: createForm.telephone || null,
        }),
      }));
      setCreateForm({ nom: "", prenom: "", classe_id: "", email: "", telephone: "" });
      setShowCreateForm(false);
      setPage(1);
      setQuery("");
      setStatusFilter("active");
      setNotice("Fiche élève créée.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La création a échoué.");
    } finally {
      setCreateBusy(false);
    }
  }

  async function printQrCards() {
    if (printing || visibleStudents.length === 0) return;
    setPrinting(true);
    setPrintError("");

    const images = Array.from(document.querySelectorAll<HTMLImageElement>("[data-qr-print]"));
    await Promise.all(images.map((image) => image.complete
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          image.addEventListener("load", () => resolve(), { once: true });
          image.addEventListener("error", () => resolve(), { once: true });
        })
    ));

    const failedImages = images.filter((image) => image.naturalWidth === 0);
    if (failedImages.length > 0) {
      setPrintError(`${failedImages.length} code(s) QR n'ont pas pu être chargés. Vérifiez la connexion puis réessayez.`);
      setPrinting(false);
      return;
    }

    window.print();
    setPrinting(false);
  }

  const studentsForPrint = useMemo(() => {
    if (classFilter === "all") return students;
    return students.filter((s) => s.classe_id === classFilter);
  }, [students, classFilter]);

  return (
    <section className={styles.manager} aria-label="Gestion des QR élèves">
      {/* Create Student Panel */}
      <div className={styles.panel}>
        <div className={styles.pagination}>
          <div>
            <h2 className={styles.panelTitle}>{showCreateForm ? "Annuler la création" : "Ajouter un élève"}</h2>
            <p className={styles.hint}>Les matricules permanents et codes QR sont générés automatiquement.</p>
          </div>
          <button className={styles.buttonSecondary} type="button" onClick={() => { setShowCreateForm(!showCreateForm); setError(""); setNotice(""); }}>
            {showCreateForm ? "Masquer le formulaire" : "Afficher le formulaire"}
          </button>
        </div>

        {showCreateForm && (
          <form onSubmit={handleCreateStudent} className={styles.manager} style={{ marginTop: 16 }}>
            <div className={styles.formGrid}>
              <label className={styles.field}>Nom *
                <input className={styles.input} required minLength={1} maxLength={100} value={createForm.nom} onChange={(event) => setCreateForm({ ...createForm, nom: event.target.value })} />
              </label>
              <label className={styles.field}>Prénom
                <input className={styles.input} maxLength={100} value={createForm.prenom} onChange={(event) => setCreateForm({ ...createForm, prenom: event.target.value })} />
              </label>
              <label className={styles.field}>Classe *
                <select className={styles.select} required value={createForm.classe_id} onChange={(event) => setCreateForm({ ...createForm, classe_id: event.target.value })}>
                  <option value="">Choisir une classe</option>
                  {classes.map((item) => <option key={item.id} value={item.id}>{item.nom}</option>)}
                </select>
              </label>
              <label className={styles.field}>E-mail (facultatif)
                <input className={styles.input} type="email" value={createForm.email} onChange={(event) => setCreateForm({ ...createForm, email: event.target.value })} />
              </label>
              <label className={styles.field}>Téléphone (facultatif)
                <input className={styles.input} maxLength={32} value={createForm.telephone} onChange={(event) => setCreateForm({ ...createForm, telephone: event.target.value })} />
              </label>
            </div>
            <div className={styles.actions}>
              <button className={styles.button} type="submit" disabled={createBusy || !createForm.classe_id}>
                {createBusy ? "Création…" : "Ajouter l'élève"}
              </button>
              <button className={styles.buttonSecondary} type="button" onClick={() => { setShowCreateForm(false); setCreateForm({ nom: "", prenom: "", classe_id: "", email: "", telephone: "" }); setError(""); }}>Annuler</button>
            </div>
            {error && <p className={styles.error} role="alert">{error}</p>}
            {notice && <p className={styles.success} role="status">{notice}</p>}
          </form>
        )}
      </div>

      {/* Students List Panel */}
      <div className={styles.panel}>
        <div className={styles.pagination}>
          <div>
            <h2 className={styles.panelTitle}>Liste des élèves</h2>
            <p className={styles.hint}>{total.toLocaleString("fr-FR")} dossier(s) correspondant(s).</p>
          </div>
          <button className={styles.buttonSecondary} type="button" onClick={() => void load()} disabled={loading}>Actualiser</button>
        </div>

        <div className={styles.toolbar}>
          <label className={styles.field}>
            Rechercher
            <input
              className={styles.input}
              value={query}
              onChange={(event) => { setQuery(event.target.value); setPage(1); }}
              placeholder="Nom, prénom ou matricule"
            />
          </label>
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
        </div>

        {error ? <p className={styles.error} role="alert">{error}</p> : null}
        {notice ? <p className={styles.success} role="status">{notice}</p> : null}
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Élève</th><th>Classe</th><th>Matricule permanent</th><th>Contact</th><th>État</th><th>QR</th><th>Actions</th></tr></thead>
            <tbody>
              {students.map((student) => {
                const fullName = [student.prenom, student.nom].filter(Boolean).join(" ");
                const initials = [student.prenom?.[0], student.nom[0]].filter(Boolean).join("").toUpperCase();
                return (
                  <tr key={student.id} onClick={() => void openStudentModal(student)} style={{ cursor: "pointer" }}>
                    <td>
                      <div className={styles.studentIdentity}>
                        <span className={styles.studentInitials}>{initials}</span>
                        <span><strong className={styles.name}>{fullName}</strong></span>
                      </div>
                    </td>
                    <td>{className.get(student.classe_id) ?? "—"}</td>
                    <td><span className={styles.muted}>{student.matricule ?? "À attribuer (dossier historique)"}</span></td>
                    <td>{student.telephone ?? student.email ?? "—"}</td>
                    <td><span className={statusFilter === "archived" ? styles.status : styles.statusSuccess}>{statusFilter === "archived" ? "Archivé" : "Actif"}</span></td>
                    <td>{statusFilter === "active" ? <span className={styles.muted}>{student.code_qr.slice(0, 12)}…</span> : "—"}</td>
                    <td>
                      <div className={styles.actions}>
                        <button
                          className={styles.buttonSecondary}
                          type="button"
                          onClick={(e) => { e.stopPropagation(); void openStudentModal(student); }}
                          disabled={busy || modalLoading}
                        >
                          {modalLoading && selectedStudent?.id === student.id ? "Chargement…" : "Voir QR"}
                        </button>
                        {statusFilter === "active" && (
                          <button
                            className={styles.buttonSecondary}
                            type="button"
                            onClick={(e) => { e.stopPropagation(); void rotateQr(student.id); }}
                            disabled={busy}
                          >
                            Renouveler
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && !students.length ? (
                <tr><td colSpan={7} className={styles.empty}>Aucun dossier ne correspond à cette sélection.</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {loading ? <p className={styles.hint}>Chargement du répertoire…</p> : null}
        <div className={styles.pagination}>
          <span className={styles.hint}>Page {page} sur {totalPages} · {PAGE_SIZE} lignes maximum par page</span>
          <div className={styles.actions}>
            <button className={styles.buttonSecondary} type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1 || loading}>Précédent</button>
            <button className={styles.buttonSecondary} type="button" onClick={() => setPage((value) => Math.min(totalPages, value + 1))} disabled={page >= totalPages || loading}>Suivant</button>
          </div>
        </div>
        <p className={styles.hint}>Cliquez sur une ligne ou sur « Voir QR » pour afficher le code QR de l&apos;élève.</p>
      </div>

      {/* Print QR Cards */}
      <div className={styles.panel}>
        <div className={styles.pagination}>
          <div>
            <h2 className={styles.panelTitle}>Imprimer les cartes QR</h2>
            <p className={styles.hint}>{studentsForPrint.length} élève(s) pour la classe sélectionnée.</p>
          </div>
          <button
            className={styles.button}
            type="button"
            onClick={printQrCards}
            disabled={printing || studentsForPrint.length === 0}
          >
            {printing ? "Préparation…" : "Imprimer les cartes"}
          </button>
        </div>

        {printError ? <p className={styles.error} role="alert">{printError}</p> : null}

        <div className={styles.cards} style={{ marginTop: 16 }}>
          {studentsForPrint.map((student) => {
            const fullName = [student.prenom, student.nom].filter(Boolean).join(" ");
            return (
              <article key={student.id} className={styles.card} style={{ breakInside: "avoid", pageBreakInside: "avoid" }}>
                <div className={styles.cardHead}>
                  <strong>UNIVIA</strong>
                  <span>{className.get(student.classe_id) ?? "Classe"}</span>
                </div>
                <div className={styles.cardBody}>
                  <div className={styles.identity}>
                    <div className={styles.avatar}>
                      <span>{(student.prenom || student.nom).charAt(0).toUpperCase()}</span>
                    </div>
                    <div className={styles.studentName}>{fullName}</div>
                    <div className={styles.studentCode}>Matricule : {student.matricule ?? "Non attribué"}</div>
                  </div>
                  <div className={styles.qr}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- QR PNG généré par l'API authentifiée de l'établissement. */}
                    <img
                      src={`/api/schools/${encodeURIComponent(slug)}/cards/qr?code=${encodeURIComponent(student.code_qr)}`}
                      alt={`Code QR de ${fullName}`}
                      data-qr-print="true"
                      width={120}
                      height={120}
                    />
                  </div>
                </div>
                <footer className={styles.cardFooter}>{className.get(student.classe_id) ?? "Classe"}</footer>
              </article>
            );
          })}
          {studentsForPrint.length === 0 ? (
            <p className={styles.empty}>Aucun élève à imprimer pour ce filtre.</p>
          ) : null}
        </div>

      </div>

      {/* Student Detail Modal with QR */}
      {selectedStudent && (
        <div className={styles.modalBackdrop} onClick={closeStudentModal} aria-hidden="true" />
      )}
      {selectedStudent && (
        <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="student-detail-title">
          <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
            <header className={styles.modalHeader}>
              <h2 id="student-detail-title" className={styles.modalTitle}>
                {selectedStudent.prenom ? `${selectedStudent.prenom} ${selectedStudent.nom}` : selectedStudent.nom}
              </h2>
              <button
                className={styles.modalClose}
                type="button"
                onClick={closeStudentModal}
                aria-label="Fermer la fiche élève"
              >
                ×
              </button>
            </header>

            {modalLoading ? (
              <div className={styles.modalLoading}>Chargement des détails…</div>
            ) : (
              <>
                {modalError && <p className={styles.modalError} role="alert">{modalError}</p>}

                <div className={styles.modalBody}>
                  <div className={styles.modalGrid}>
                    <div className={styles.modalMain}>
                      <div className={styles.studentCard}>
                        <div className={styles.studentCardHeader}>
                          <div className={styles.avatar}>
                            {selectedStudent.photo_url ? (
                              // eslint-disable-next-line @next/next/no-img-element -- URL Supabase Storage résolue pour le portrait.
                              <img src={selectedStudent.photo_url} alt="" onError={(event) => { event.currentTarget.style.display = "none"; }} />
                            ) : null}
                            <span>{(selectedStudent.prenom || selectedStudent.nom).charAt(0).toUpperCase()}</span>
                          </div>
                          <div className={styles.studentCardIdentity}>
                            <div className={styles.studentCardName}>{selectedStudent.prenom ? `${selectedStudent.prenom} ${selectedStudent.nom}` : selectedStudent.nom}</div>
                            <div className={styles.studentCardClass}>{className.get(selectedStudent.classe_id) ?? "Classe inconnue"}</div>
                            <div className={styles.studentCardMatricule}>Matricule : {selectedStudent.matricule ?? "Non attribué"}</div>
                          </div>
                        </div>
                        <div className={styles.studentCardContacts}>
                          {selectedStudent.email && (
                            <div className={styles.contactRow}>
                              <span className={styles.contactLabel}>E-mail</span>
                              <span>{selectedStudent.email}</span>
                            </div>
                          )}
                          {selectedStudent.telephone && (
                            <div className={styles.contactRow}>
                              <span className={styles.contactLabel}>Téléphone</span>
                              <span>{selectedStudent.telephone}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className={styles.modalSidebar}>
                      <div className={styles.qrSection}>
                        <h3 className={styles.qrTitle}>Code QR</h3>
                        <p className={styles.qrHint}>Ce code identifie l&apos;élève pour le pointage. Il est opaque et ne contient aucune donnée personnelle.</p>
                        <div className={styles.qrImage}>
                          {/* eslint-disable-next-line @next/next/no-img-element -- QR PNG généré par l'API authentifiée de l'établissement. */}
                          <img
                            src={`/api/schools/${encodeURIComponent(slug)}/cards/qr?code=${encodeURIComponent(selectedStudent.code_qr)}`}
                            alt={`Code QR de ${selectedStudent.prenom ? `${selectedStudent.prenom} ` : ""}${selectedStudent.nom}`}
                            width={220}
                            height={220}
                          />
                        </div>
                        <div className={styles.qrCodeDisplay}>
                          <label>Jeton technique</label>
                          <code>{selectedStudent.code_qr}</code>
                        </div>
                        <div className={styles.qrActions}>
                          <button
                            className={styles.buttonSecondary}
                            type="button"
                            onClick={() => handleUpdateStudent({ nom: selectedStudent.nom, prenom: selectedStudent.prenom, email: selectedStudent.email, telephone: selectedStudent.telephone })}
                            disabled={busy}
                          >
                            Modifier les coordonnées
                          </button>
                          {statusFilter === "active" && (
                            <>
                              <button
                                className={styles.button}
                                type="button"
                                onClick={handleRotateQrInModal}
                                disabled={busy}
                              >
                                {busy ? "Renouvellement…" : "Renouveler le QR"}
                              </button>
                              <p className={styles.qrWarning}>Le renouvellement révoque l&apos;ancien code immédiatement. Les cartes déjà imprimées avec l&apos;ancien code ne fonctionneront plus.</p>
                            </>
                          )}
                          <button
                            className={styles.buttonSecondary}
                            type="button"
                            onClick={() => handleArchiveStudent(selectedStudent)}
                            disabled={busy}
                          >
                            {selectedStudent.archived_at ? "Réactiver" : "Archiver"}
                          </button>
                          <button
                            className={styles.buttonDanger}
                            type="button"
                            onClick={() => handleDeleteStudent(selectedStudent)}
                            disabled={busy}
                          >
                            Supprimer définitivement
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            <footer className={styles.modalFooter}>
              <button className={styles.buttonSecondary} type="button" onClick={closeStudentModal}>Fermer</button>
            </footer>
          </div>
        </div>
      )}
    </section>
  );
}