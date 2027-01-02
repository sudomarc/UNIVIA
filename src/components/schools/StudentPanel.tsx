"use client";

/**
 * Fiche élève en panneau par-dessus l'espace (disposition 2,
 * tranche 2) : on ne quitte jamais la liste, ni son filtre.
 * Desktop : tiroir droit ; mobile : feuille montante.
 *
 * Segments : Scolarité (données déjà chargées par la liste),
 * Présence (pointages du jour via l'API tenant existante
 * /attendance?eleve=, gardée rôle + établissement côté serveur),
 * Notes uniquement hors pilote — le module notes est gelé pendant
 * le pilote, le segment n'existe donc pas en pilote.
 * Actions dans le menu … fourni par l'appelant.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { ActionMenu, type ActionMenuItem } from "@/components/ui/ActionMenu";
import { Panel } from "@/components/ui/motion";
import { hasOpenModal } from "@/components/ui/Modal";
import type { StudentCommandSegment } from "@/lib/command-palette";

export type StudentPanelStudent = {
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

type AttendanceEntry = {
  id: string;
  scanned_at: string;
  statut: "present" | "absent" | "retard";
  motif: string | null;
};

const STATUS_LABEL: Record<AttendanceEntry["statut"], string> = {
  present: "Présent",
  absent: "Absent",
  retard: "En retard",
};

export default function StudentPanel({
  slug,
  student,
  classLabel,
  segment,
  onSegmentChange,
  onClose,
  notesAvailable,
  loading = false,
  error = "",
  menuItems,
  children,
}: {
  slug: string;
  student: StudentPanelStudent;
  classLabel: string;
  segment: StudentCommandSegment;
  onSegmentChange: (segment: StudentCommandSegment) => void;
  onClose: () => void;
  /** Faux en pilote : le segment Notes n'est pas proposé. */
  notesAvailable: boolean;
  loading?: boolean;
  error?: string;
  menuItems?: ActionMenuItem[];
  /** Contenu Scolarité propre à l'appelant (QR, actions…). */
  children?: ReactNode;
}) {
  const fullName = [student.prenom, student.nom].filter(Boolean).join(" ");
  const initials = [student.prenom?.[0], student.nom[0]].filter(Boolean).join("").toUpperCase();
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<Element | null>(null);

  const [attendance, setAttendance] = useState<AttendanceEntry[] | null>(null);
  const [attendanceError, setAttendanceError] = useState("");

  // Focus : fermeture à l'ouverture, restauration à la fermeture, Échap.
  useEffect(() => {
    previouslyFocused.current = document.activeElement;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      // Pile : une modale ouverte depuis la fiche (édition,
      // confirmation) capte Échap et le focus ; la fiche ne se
      // ferme qu'ensuite, au prochain Échap.
      if (hasOpenModal()) return;
      if (event.key === "Escape") onClose();
      if (event.key === "Tab" && panelRef.current) {
        // Modale : le focus reste dans la fiche.
        const focusables = panelRef.current.querySelectorAll<HTMLElement>(
          'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (previouslyFocused.current instanceof HTMLElement) {
        previouslyFocused.current.focus();
      }
    };
    // onClose stable côté appelants (useCallback ou fermeture simple) :
    // on ne veut le focus qu'une fois, à l'ouverture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadAttendance = useCallback(async () => {
    setAttendanceError("");
    try {
      const response = await fetch(
        `/api/schools/${encodeURIComponent(slug)}/attendance?eleve=${encodeURIComponent(student.id)}&perPage=20`,
        { credentials: "same-origin", cache: "no-store" }
      );
      if (!response.ok) throw new Error("indisponible");
      const body = (await response.json()) as { attendances?: AttendanceEntry[] };
      setAttendance(body.attendances ?? []);
    } catch {
      setAttendance([]);
      setAttendanceError("Les pointages du jour ne sont pas disponibles pour le moment.");
    }
  }, [slug, student.id]);

  useEffect(() => {
    if (segment === "presence" && attendance === null) {
      const timer = window.setTimeout(() => void loadAttendance(), 0);
      return () => window.clearTimeout(timer);
    }
  }, [segment, attendance, loadAttendance]);

  const segments: { id: StudentCommandSegment; label: string }[] = [
    ...(notesAvailable ? [{ id: "notes" as const, label: "Notes" }] : []),
    { id: "scolarite", label: "Scolarité" },
    { id: "presence", label: "Présence" },
  ];
  const activeSegment = segments.some((item) => item.id === segment) ? segment : "scolarite";

  return (
    <>
      <button
        type="button"
        className={styles.studentPanelBackdrop}
        aria-label="Fermer la fiche élève"
        onClick={onClose}
      />
      <div ref={panelRef}>
      <Panel label={`Fiche de ${fullName}`} className={styles.studentPanel}>
        <div className={styles.studentPanelHeader}>
          <span className={styles.avatar} aria-hidden="true">
            {student.photo_url ? (
              // eslint-disable-next-line @next/next/no-img-element -- URL Storage dynamique
              <img src={student.photo_url} alt="" onError={(event) => { event.currentTarget.style.display = "none"; }} />
            ) : null}
            <span>{initials}</span>
          </span>
          <div className={styles.studentPanelIdentity}>
            <h2 className={styles.studentPanelName}>{fullName}</h2>
            <p className={styles.studentPanelMeta}>
              {classLabel}
              {student.matricule ? ` · N° ${student.matricule}` : ""}
              {student.archived_at ? " · Archivé" : ""}
            </p>
          </div>
          {menuItems && menuItems.length > 0 ? (
            <ActionMenu label={`Actions pour ${fullName}`} items={menuItems} />
          ) : null}
          <button
            ref={closeRef}
            type="button"
            className={styles.studentPanelClose}
            aria-label="Fermer la fiche"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className={styles.studentPanelSegments}>
          <div className={styles.tabList} role="tablist" aria-label="Sections de la fiche">
            {segments.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={activeSegment === item.id}
                className={activeSegment === item.id ? styles.tabActive : styles.tab}
                onClick={() => onSegmentChange(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.studentPanelBody}>
          {loading ? <p className={styles.hint} role="status">Chargement de la fiche…</p> : null}
          {error ? <p className={styles.error} role="alert">{error}</p> : null}

          {activeSegment === "scolarite" ? (
            <div key="scolarite" className={`${styles.segmentEnter} ${styles.sectionStack}`}>
              <div className={styles.studentCardContacts}>
                <div className={styles.contactRow}>
                  <span className={styles.contactLabel}>Classe</span>
                  <span>{classLabel}</span>
                </div>
                <div className={styles.contactRow}>
                  <span className={styles.contactLabel}>Matricule</span>
                  <span>{student.matricule ?? "À attribuer"}</span>
                </div>
                {student.email ? (
                  <div className={styles.contactRow}>
                    <span className={styles.contactLabel}>E-mail</span>
                    <span>{student.email}</span>
                  </div>
                ) : null}
                {student.telephone ? (
                  <div className={styles.contactRow}>
                    <span className={styles.contactLabel}>Téléphone</span>
                    <span>{student.telephone}</span>
                  </div>
                ) : null}
                <div className={styles.contactRow}>
                  <span className={styles.contactLabel}>État</span>
                  <span>{student.archived_at ? "Archivé" : "Actif"}</span>
                </div>
              </div>
              {children}
            </div>
          ) : null}

          {activeSegment === "presence" ? (
            <div key="presence" className={`${styles.segmentEnter} ${styles.sectionStack}`}>
              <h3 className={styles.panelTitle}>Pointages du jour</h3>
              {attendanceError ? <p className={styles.error} role="alert">{attendanceError}</p> : null}
              {attendance === null ? (
                <div className={styles.skeletonList} aria-hidden="true">
                  {[0, 1, 2].map((row) => (
                    <div key={row} className={styles.skeletonRow}>
                      <span className={styles.skeletonAvatar} />
                      <span className={styles.skeletonLine} />
                    </div>
                  ))}
                </div>
              ) : attendance.length === 0 && !attendanceError ? (
                <p className={styles.hint}>Aucun pointage aujourd&apos;hui pour cet élève.</p>
              ) : (
                <ul className={styles.panelList}>
                  {attendance.map((entry) => (
                    <li key={entry.id} className={styles.listRow}>
                      <span className={styles.listMain}>
                        <span className={styles.listTitle}>
                          {new Date(entry.scanned_at).toLocaleTimeString("fr-FR", {
                            timeZone: "Africa/Conakry",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        {entry.motif ? <span className={styles.listMeta}>{entry.motif}</span> : null}
                      </span>
                      <span
                        className={
                          entry.statut === "present"
                            ? styles.statusSuccess
                            : entry.statut === "absent"
                              ? styles.statusDanger
                              : styles.statusWarning
                        }
                      >
                        {STATUS_LABEL[entry.statut]}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          {activeSegment === "notes" && notesAvailable ? (
            <div key="notes" className={`${styles.segmentEnter} ${styles.sectionStack}`}>
              <h3 className={styles.panelTitle}>Notes</h3>
              <p className={styles.hint}>
                La saisie et la consultation des notes vivent dans l&apos;écran Notes,
                par évaluation. La fiche reste ici, la liste aussi.
              </p>
              <Link className={styles.button} href={`/${slug}/grades`}>
                Ouvrir les notes
              </Link>
            </div>
          ) : null}
        </div>
      </Panel>
      </div>
    </>
  );
}
