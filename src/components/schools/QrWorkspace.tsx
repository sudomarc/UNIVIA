"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Modal, ConfirmModal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/FormField";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { readListCache, writeListCache } from "@/components/schools/listCache";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";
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
      nom_invalide: "Le nom est requis (100 caractères maximum).",
      prenom_invalide: "Le prénom est trop long (100 caractères maximum).",
      email_invalide: "L'adresse e-mail n'est pas valide.",
      telephone_invalide: "Le téléphone est trop long (32 caractères maximum).",
      aucune_modification: "Aucune modification à enregistrer.",
      modification_impossible: "La modification a échoué. Réessayez.",
      etudiant_invalide: "Cette fiche élève est introuvable.",
      eleve_introuvable: "Cette fiche élève est introuvable.",
      corps_invalide: "Vérifiez les champs saisis.",
      statut_invalide: "Ce changement d'état n'est pas autorisé.",
    };
    throw new Error(labels[code] ?? "Une erreur est survenue. Vérifiez les informations et réessayez.");
  }
  return body as T;
}

export default function QrWorkspace({
  slug,
  classes,
  qrImageSrc,
  initialStudentId,
  initialSegment,
  notesAvailable,
}: {
  slug: string;
  classes: ClassItem[];
  /** Démo : QR généré localement, aucun appel à l'API cartes. */
  qrImageSrc?: (code: string) => string;
  /** Lien profond commande « notes Aïcha » : fiche ouverte au bon segment. */
  initialStudentId?: string | null;
  initialSegment?: StudentCommandSegment;
  /** Faux en pilote (module notes gelé) : pas de segment Notes. */
  notesAvailable?: boolean;
}) {
  const showNotes =
    notesAvailable ?? process.env.NEXT_PUBLIC_UNIVIA_PILOT_MODE === "off";
  const qrSrc = (code: string) =>
    qrImageSrc ? qrImageSrc(code) : `/api/schools/${encodeURIComponent(slug)}/cards/qr?code=${encodeURIComponent(code)}`;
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
  const [panelSegment, setPanelSegment] = useState<StudentCommandSegment>("scolarite");
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState("");
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ nom: "", prenom: "", classe_id: "", email: "", telephone: "" });
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState("");
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState<{ student: Student; action: "archive" | "delete" } | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ nom: "", prenom: "", email: "", telephone: "" });
  const [editError, setEditError] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  const className = useMemo(() => new Map(classes.map((item) => [item.id, item.nom])), [classes]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const studentsForPrint = useMemo(() => {
    if (classFilter === "all") return students;
    return students.filter((s) => s.classe_id === classFilter);
  }, [students, classFilter]);

  const fetchPage = useCallback(async (targetPage: number) => {
    const params = new URLSearchParams({
      page: String(targetPage),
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
    writeListCache(`students:${slug}:${params.toString()}`, result);
    return result;
  }, [slug, query, classFilter, statusFilter]);

  const load = useCallback(async () => {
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
      const result = await fetchPage(page);
      setStudents(result.students);
      setTotal(result.total);
      if (page * PAGE_SIZE < result.total) void fetchPage(page + 1).catch(() => undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de charger les dossiers.");
    } finally {
      setLoading(false);
    }
  }, [slug, page, query, classFilter, statusFilter, fetchPage]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Initial data fetch on mount and dependency changes
    load();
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

  async function openStudentModal(student: Student, segment: StudentCommandSegment = "scolarite") {
    setPanelSegment(segment);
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
        // Jamais de code brut : libellé français ou repli générique.
        throw new Error(
          body.error === "eleve_introuvable" || body.error === "etudiant_invalide"
            ? "Cette fiche élève est introuvable."
            : "Impossible de charger les détails de l'élève."
        );
      }
      const data = await response.json();
      setSelectedStudent(data.student);
    } catch (cause) {
      setModalError(cause instanceof Error ? cause.message : "Impossible de charger les détails.");
    } finally {
      setModalLoading(false);
    }
  }

  useEffect(() => {
    if (!initialStudentId) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(
          `/api/schools/${encodeURIComponent(slug)}/students/${encodeURIComponent(initialStudentId)}`,
          { credentials: "same-origin", cache: "no-store" }
        );
        if (!response.ok || cancelled) return;
        const data = (await response.json()) as { student?: Student };
        if (data.student && !cancelled) {
          await openStudentModal(data.student, initialSegment ?? "scolarite");
        }
      } catch {
        // Fiche introuvable : la liste reste, rien n'est inventé.
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ouverture unique du lien profond
  }, [initialStudentId]);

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
      await openStudentModal(selectedStudent, panelSegment);
    } catch (cause) {
      setModalError(cause instanceof Error ? cause.message : "Le QR n'a pas pu être renouvelé.");
    } finally {
      setBusy(false);
    }
  }

  function openEditStudent() {
    if (!selectedStudent) return;
    setEditForm({
      nom: selectedStudent.nom,
      prenom: selectedStudent.prenom ?? "",
      email: selectedStudent.email ?? "",
      telephone: selectedStudent.telephone ?? "",
    });
    setEditError("");
    setEditOpen(true);
  }

  async function handleUpdateStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedStudent || busy) return;
    const changes = {
      nom: editForm.nom.trim(),
      prenom: editForm.prenom.trim() || null,
      email: editForm.email.trim() || null,
      telephone: editForm.telephone.trim() || null,
    };
    if (
      changes.nom === selectedStudent.nom &&
      changes.prenom === (selectedStudent.prenom ?? null) &&
      changes.email === (selectedStudent.email ?? null) &&
      changes.telephone === (selectedStudent.telephone ?? null)
    ) {
      setEditError("Aucune modification : les coordonnées sont déjà à jour.");
      return;
    }
    setBusy(true);
    setEditError("");
    setModalError("");
    try {
      await requestJson(await fetch(
        `/api/schools/${encodeURIComponent(slug)}/students/${encodeURIComponent(selectedStudent.id)}`,
        { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(changes) }
      ));
      setEditOpen(false);
      setNotice("Fiche élève mise à jour.");
      await load();
      await openStudentModal(selectedStudent, panelSegment);
    } catch (cause) {
      setEditError(cause instanceof Error ? cause.message : "La modification a échoué.");
    } finally {
      setBusy(false);
    }
  }

  function confirmArchiveStudent(student: Student) {
    setDeleteConfirm({ student, action: "archive" });
  }

  function confirmDeleteStudent(student: Student) {
    setDeleteConfirm({ student, action: "delete" });
  }

  async function handleConfirmedDelete() {
    if (!deleteConfirm || deleteBusy) return;
    const { student, action } = deleteConfirm;
    setDeleteBusy(true);
    setError("");
    try {
      if (action === "archive") {
        await requestJson(await fetch(
          `/api/schools/${encodeURIComponent(slug)}/students/${encodeURIComponent(student.id)}`,
          { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ archived: !student.archived_at }) }
        ));
        setNotice(action === "archive" ? (student.archived_at ? "Élève réactivé." : "Élève archivé.") : "");
      } else {
        await requestJson(await fetch(
          `/api/schools/${encodeURIComponent(slug)}/students/${encodeURIComponent(student.id)}`,
          { method: "DELETE", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmation: "SUPPRIMER DEFINITIVEMENT" }) }
        ));
        setNotice("Élève et données liées supprimés définitivement.");
      }
      await load();
      if (selectedStudent?.id === student.id) closeStudentModal();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "L'opération a échoué.");
    } finally {
      setDeleteBusy(false);
      setDeleteConfirm(null);
    }
  }

  async function handleCreateStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!createForm.nom || !createForm.classe_id) return;
    setCreateBusy(true);
    setCreateError("");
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
      setCreateModalOpen(false);
      setPage(1);
      setQuery("");
      setStatusFilter("active");
      setNotice("Fiche élève créée.");
      await load();
    } catch (cause) {
      setCreateError(cause instanceof Error ? cause.message : "La création a échoué.");
    } finally {
      setCreateBusy(false);
    }
  }

  async function printQrCards() {
    if (printing || studentsForPrint.length === 0) return;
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

  return (
    <section className={styles.manager} aria-label="Gestion des QR élèves">
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          <h2 className={styles.title}>Cartes QR</h2>
          <p className={styles.lead}>{total.toLocaleString("fr-FR")} élève{total > 1 ? "s" : ""}</p>
        </div>
        <div className={styles.headerActions}>
          <ActionMenu label="Plus d'actions" items={[{ label: "Actualiser", disabled: loading, onSelect: () => void load() }]} />
          <button type="button" className={styles.button} onClick={() => setCreateModalOpen(true)}>+ Nouvel élève</button>
        </div>
      </div>
      {/* Create Student Modal */}
      <Modal
        isOpen={createModalOpen}
        onClose={() => { setCreateModalOpen(false); setCreateError(""); setCreateForm({ nom: "", prenom: "", classe_id: "", email: "", telephone: "" }); }}
        title="Nouvel élève"
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => { setCreateModalOpen(false); setCreateForm({ nom: "", prenom: "", classe_id: "", email: "", telephone: "" }); setCreateError(""); }}>Annuler</Button>
            <Button type="submit" form="create-student-form" loading={createBusy} disabled={createBusy || !createForm.classe_id}>
              Ajouter
            </Button>
          </>
        }
      >
        <form id="create-student-form" onSubmit={handleCreateStudent} className={styles.manager} style={{ marginTop: 8 }}>
          <div className={styles.formGrid}>
            <Input
              label="Nom"
              required
              maxLength={100}
              value={createForm.nom}
              onChange={(event) => setCreateForm({ ...createForm, nom: event.target.value })}
              error={createError}
            />
            <Input
              label="Prénom"
              maxLength={100}
              value={createForm.prenom}
              onChange={(event) => setCreateForm({ ...createForm, prenom: event.target.value })}
            />
            <Select
              label="Classe"
              required
              value={createForm.classe_id}
              onChange={(event) => setCreateForm({ ...createForm, classe_id: event.target.value })}
              options={classes.map((item) => ({ value: item.id, label: item.nom }))}
              placeholder="Choisir une classe"
            />
            <Input
              label="E-mail (facultatif)"
              type="email"
              value={createForm.email}
              onChange={(event) => setCreateForm({ ...createForm, email: event.target.value })}
            />
            <Input
              label="Téléphone (facultatif)"
              maxLength={32}
              value={createForm.telephone}
              onChange={(event) => setCreateForm({ ...createForm, telephone: event.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Fiche élève en panneau par-dessus la liste (tranche 2) :
          liste et filtres conservés, actions dans le menu … */}
      {selectedStudent ? (
        <StudentPanel
          slug={slug}
          student={selectedStudent}
          classLabel={className.get(selectedStudent.classe_id ?? "") ?? "Classe inconnue"}
          segment={panelSegment}
          onSegmentChange={setPanelSegment}
          onClose={closeStudentModal}
          notesAvailable={showNotes}
          loading={modalLoading}
          error={modalError}
          menuItems={[
            {
              label: "Modifier les coordonnées",
              disabled: busy,
              onSelect: openEditStudent,
            },
            ...(!selectedStudent.archived_at
              ? [{ label: "Renouveler le QR", disabled: busy, onSelect: () => void handleRotateQrInModal() }]
              : []),
            {
              label: selectedStudent.archived_at ? "Réactiver" : "Archiver",
              disabled: busy,
              onSelect: () => confirmArchiveStudent(selectedStudent),
            },
            {
              label: "Supprimer définitivement",
              danger: true,
              disabled: busy,
              onSelect: () => confirmDeleteStudent(selectedStudent),
            },
          ]}
        >
          <div className={styles.qrSection}>
            <h3 className={styles.qrTitle}>Code QR</h3>
            <p className={styles.qrHint}>Ce code identifie l&apos;élève pour le pointage. Il est opaque et ne contient aucune donnée personnelle.</p>
            <div className={styles.qrImage}>
              {/* eslint-disable-next-line @next/next/no-img-element -- QR PNG generated by authenticated school API */}
              <img
                src={qrSrc(selectedStudent.code_qr)}
                alt={`Code QR de ${selectedStudent.prenom ? `${selectedStudent.prenom} ` : ""}${selectedStudent.nom}`}
                width={220}
                height={220}
              />
            </div>
            <div className={styles.qrCodeDisplay}>
              <label>Jeton technique</label>
              <code>{selectedStudent.code_qr}</code>
            </div>
            {!selectedStudent.archived_at ? (
              <p className={styles.qrWarning}>Le renouvellement du QR (menu …) révoque l&apos;ancien code immédiatement. Les cartes déjà imprimées avec l&apos;ancien code ne fonctionneront plus.</p>
            ) : null}
          </div>
        </StudentPanel>
      ) : null}

      {/* Édition des coordonnées : vrai formulaire, PATCH des valeurs saisies */}
      <Modal
        isOpen={editOpen}
        onClose={() => { if (!busy) setEditOpen(false); }}
        title="Modifier les coordonnées"
        size="md"
        closeOnEscape={!busy}
        closeOnOverlayClick={!busy}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditOpen(false)} disabled={busy}>Annuler</Button>
            <Button type="submit" form="edit-student-form" loading={busy} disabled={busy || !editForm.nom.trim()}>
              Enregistrer
            </Button>
          </>
        }
      >
        <form id="edit-student-form" onSubmit={handleUpdateStudent} className={styles.manager} style={{ marginTop: 8 }}>
          <div className={styles.formGrid}>
            <Input label="Nom" required maxLength={100} value={editForm.nom}
              onChange={(event) => setEditForm({ ...editForm, nom: event.target.value })} error={editError} />
            <Input label="Prénom" maxLength={100} value={editForm.prenom}
              onChange={(event) => setEditForm({ ...editForm, prenom: event.target.value })} />
            <Input label="E-mail (facultatif)" type="email" value={editForm.email}
              onChange={(event) => setEditForm({ ...editForm, email: event.target.value })} />
            <Input label="Téléphone (facultatif)" maxLength={32} value={editForm.telephone}
              onChange={(event) => setEditForm({ ...editForm, telephone: event.target.value })} />
          </div>
        </form>
      </Modal>

      {/* Delete/Archive Confirmation Modal */}
      {deleteConfirm && (
        <ConfirmModal
          isOpen={true}
          onClose={() => setDeleteConfirm(null)}
          onConfirm={handleConfirmedDelete}
          title={deleteConfirm.action === "delete" ? "Supprimer définitivement" : deleteConfirm.student.archived_at ? "Réactiver l&apos;élève" : "Archiver l&apos;élève"}
          message={
            deleteConfirm.action === "delete"
              ? `SUPPRESSION DÉFINITIVE\n\n${deleteConfirm.student.nom} sera supprimé. Ses présences et ses règlements liés peuvent également être supprimés par les contraintes de base. Cette opération est irréversible.\n\nContinuer ?`
              : `Confirmer : ${deleteConfirm.student.archived_at ? "réactiver" : "archiver"} ${deleteConfirm.student.nom} ? Les historiques sont conservés.`
          }
          confirmLabel={deleteConfirm.action === "delete" ? "Supprimer" : deleteConfirm.student.archived_at ? "Réactiver" : "Archiver"}
          variant={deleteConfirm.action === "delete" ? "danger" : "primary"}
          confirmLoading={deleteBusy}
        />
      )}

      <div className={styles.toolbar}>
        <label className={styles.searchBar}>
          <input
            className={styles.input}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setPage(1); }}
            placeholder="Rechercher un élève…"
            aria-label="Rechercher un élève"
          />
        </label>
        <button type="button" className={styles.buttonSecondary} aria-expanded={showFilters} onClick={() => setShowFilters((value) => !value)}>Filtres</button>
        {showFilters ? (
          <>
            <Select
              label="Classe"
              value={classFilter}
              onChange={(event) => { setClassFilter(event.target.value); setPage(1); }}
              options={[{ value: "all", label: "Toutes les classes" }, ...classes.map((item) => ({ value: item.id, label: item.nom }))]}
              className={styles.field}
            />
            <Select
              label="Statut"
              value={statusFilter}
              onChange={(event) => { setStatusFilter(event.target.value as StatusFilter); setPage(1); }}
              options={[{ value: "active", label: "Actifs" }, { value: "archived", label: "Archivés" }]}
              className={styles.field}
            />
          </>
        ) : null}
      </div>
      <div className={styles.panel}>
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
        {notice ? <p className={styles.success} role="status">{notice}</p> : null}

        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Élève</th><th>Classe</th><th>Matricule</th><th>Contact</th><th>État</th><th>QR</th><th>Actions</th></tr></thead>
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
                    <td><span className={styles.muted}>{student.matricule ?? "À attribuer"}</span></td>
                    <td>{student.telephone ?? student.email ?? "—"}</td>
                    <td><span className={student.archived_at ? styles.status : styles.statusSuccess}>{student.archived_at ? "Archivé" : "Actif"}</span></td>
                    <td>{!student.archived_at ? <span className={styles.muted}>{student.code_qr.slice(0, 12)}…</span> : "—"}</td>
                    <td>
                      <div onClick={(e) => e.stopPropagation()}>
                        <ActionMenu
                          label={"Actions pour " + fullName}
                          items={[
                            { label: modalLoading && selectedStudent?.id === student.id ? "Chargement…" : "Ouvrir la fiche", disabled: busy || modalLoading, onSelect: () => void openStudentModal(student) },
                            ...(!student.archived_at ? [{ label: "Renouveler le QR", disabled: busy, onSelect: () => void rotateQr(student.id) }] : []),
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!loading && !students.length ? (
          <EmptyState title="Aucun élève" description={query ? "Essayez un autre nom." : "Ajoutez le premier élève."} action={query ? undefined : <button type="button" className={styles.button} onClick={() => setCreateModalOpen(true)}>+ Nouvel élève</button>} />
        ) : null}
        {loading && !students.length ? (
          <div className={styles.skeletonList} aria-hidden="true">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
            ))}
          </div>
        ) : null}
        <div className={styles.pagination}>
          <span className={styles.hint}>Page {page} sur {totalPages}</span>
          <div className={styles.actions}>
            <Button variant="secondary" size="sm" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1 || loading}>Précédent</Button>
            <Button variant="secondary" size="sm" onClick={() => setPage((value) => Math.min(totalPages, value + 1))} disabled={page >= totalPages || loading}>Suivant</Button>
          </div>
        </div>
      </div>

      {/* Print QR Cards */}
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Impression</h2>
            <p className={styles.panelHint}>{studentsForPrint.length} carte{studentsForPrint.length > 1 ? "s" : ""}</p>
          </div>
          <Button
            onClick={printQrCards}
            disabled={printing || studentsForPrint.length === 0}
            loading={printing}
            icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9V2h12v7M6 18H4v-2h16v2h-2M10 21h4"/></svg>}
          >
            {printing ? "Préparation…" : "Imprimer"}
          </Button>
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
                    {/* eslint-disable-next-line @next/next/no-img-element -- QR PNG generated by authenticated school API */}
                    <img
                      src={qrSrc(student.code_qr)}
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
            <EmptyState title="Rien à imprimer" description="Aucun élève pour ce filtre." />
          ) : null}
        </div>
      </div>
    </section>
  );
}