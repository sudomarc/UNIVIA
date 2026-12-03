"use client";

import { useMemo, useState } from "react";
import { studentPhotoSrc } from "@/lib/student-photo-url";
import styles from "./QrCardsWorkspace.module.css";

type Student = {
  id: string;
  nom: string;
  prenom: string | null;
  code_qr: string;
  matricule: string | null;
  classe_id: string;
  photo_url: string | null;
};

type ClassItem = { id: string; nom: string };

export default function QrCardsWorkspace({
  slug,
  schoolName,
  students,
  classes,
  truncated = false,
}: {
  slug: string;
  schoolName: string;
  students: Student[];
  classes: ClassItem[];
  truncated?: boolean;
}) {
  const [classId, setClassId] = useState("all");
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  const classNames = useMemo(() => new Map(classes.map((item) => [item.id, item.nom])), [classes]);
  const visibleStudents = useMemo(
    () => classId === "all" ? students : students.filter((student) => student.classe_id === classId),
    [classId, students]
  );
  const classTitle = classId === "all"
    ? "Toutes les classes"
    : classNames.get(classId) ?? "Classe sélectionnée";

  async function printCards() {
    if (printing || visibleStudents.length === 0) return;
    setPrinting(true);
    setPrintError("");

    const images = Array.from(document.querySelectorAll<HTMLImageElement>("[data-qr-card]"));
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
    <section className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>IDENTIFICATION DES ÉLÈVES</p>
          <h1 className={styles.title}>Cartes QR imprimables</h1>
          <p className={styles.lead}>Une carte par élève, rattachée à {schoolName}. Chaque carte affiche le matricule permanent et un QR technique opaque, généré séparément par le serveur.</p>
        </div>
        <div className={styles.school}>{schoolName}</div>
      </header>

      <div className={styles.toolbar}>
        <label className={styles.filter}>
          <span>Filtrer par classe</span>
          <select value={classId} onChange={(event) => setClassId(event.target.value)}>
            <option value="all">Toutes les classes</option>
            {classes.map((item) => <option key={item.id} value={item.id}>{item.nom}</option>)}
          </select>
        </label>
        <div className={styles.printControls}>
          <span className={styles.count}>{visibleStudents.length} carte{visibleStudents.length === 1 ? "" : "s"}</span>
          <button type="button" className={styles.printButton} onClick={() => void printCards()} disabled={visibleStudents.length === 0 || printing}>
            {printing ? "Préparation des cartes…" : "Imprimer les cartes"}
          </button>
        </div>
      </div>

      {printError ? <p className={styles.printError} role="alert">{printError}</p> : null}
      {truncated ? (
        <p className={styles.notice} role="status">
          La liste atteint la limite de chargement. Utilisez le filtre par classe pour imprimer le reste des cartes.
        </p>
      ) : null}

      <h2 className={styles.printTitle}>Cartes — {classTitle}</h2>

      <div className={styles.cards}>
        {visibleStudents.map((student) => {
          const photoUrl = studentPhotoSrc(student.photo_url, process.env.NEXT_PUBLIC_SUPABASE_URL);
          const fullName = [student.prenom, student.nom].filter(Boolean).join(" ");

          return (
            <article className={styles.card} key={student.id}>
              <div className={styles.cardHead}>
                <strong>UNIVIA</strong>
                <span>{classNames.get(student.classe_id) ?? "Classe"}</span>
              </div>
              <div className={styles.cardBody}>
                <div className={styles.identity}>
                  <div className={styles.avatar}>
                    {photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- URL Supabase Storage résolue pour le portrait.
                      <img src={photoUrl} alt={fullName} onError={(event) => { event.currentTarget.style.display = "none"; }} />
                    ) : null}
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
                    data-qr-card="true"
                    width={120}
                    height={120}
                  />
                </div>
              </div>
              <footer className={styles.cardFooter}>{schoolName}</footer>
            </article>
          );
        })}
        {visibleStudents.length === 0 ? (
          <p className={styles.empty}>Aucun élève à imprimer pour ce filtre.</p>
        ) : null}
      </div>
    </section>
  );
}
