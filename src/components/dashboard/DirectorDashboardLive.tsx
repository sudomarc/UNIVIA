import Link from "next/link";
import type { DirectorDashboardSummary } from "@/lib/director-dashboard";
import styles from "./DirectorDashboardLive.module.css";

type Props = {
  slug: string;
  schoolName: string;
  date: string;
  isDemo: boolean;
  summary: DirectorDashboardSummary;
  classOptions: string[];
  courseOptions: string[];
  classFilter: string;
  courseFilter: string;
};

function formatSchoolDate(date: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Conakry",
  }).format(new Date(`${date}T12:00:00.000Z`));
}

function MetricCard({ label, value, description, index }: {
  label: string;
  value: number;
  description: string;
  index: number;
}) {
  return (
    <article className={styles.metric} data-accent={index}>
      <p className={styles.metricLabel}>{label}</p>
      <p className={styles.metricValue}>{value.toLocaleString("fr-FR")}</p>
      <p className={styles.metricDescription}>{description}</p>
    </article>
  );
}

export default function DirectorDashboardLive({
  slug,
  schoolName,
  date,
  isDemo,
  summary,
  classOptions,
  courseOptions,
  classFilter,
  courseFilter,
}: Props) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>DIRECTION · PILOTAGE</p>
          <h1 className={styles.title}>Vue générale</h1>
          <p className={styles.subtitle}>
            Activité académique et suivi des présences de {schoolName}.
          </p>
        </div>
        <div className={styles.dateBlock}>
          <span className={styles.dateLabel}>Journée scolaire sélectionnée</span>
          <time dateTime={date}>{formatSchoolDate(date)}</time>
          <span className={styles.timezone}>Fuseau horaire : Africa/Conakry</span>
        </div>
      </header>

      <form className={styles.filters} action={`/${slug}/dashboard`} method="get">
        <label className={styles.filterField}>
          <span>Date</span>
          <input className={styles.filterControl} type="date" name="date" value={date} readOnly={false} />
        </label>
        <label className={styles.filterField}>
          <span>Classe</span>
          <select className={styles.filterControl} name="classe" defaultValue={classFilter}>
            <option value="">Toutes les classes</option>
            {classOptions.map((className) => <option key={className} value={className}>{className}</option>)}
          </select>
        </label>
        <label className={styles.filterField}>
          <span>Cours</span>
          <select className={styles.filterControl} name="cours" defaultValue={courseFilter}>
            <option value="">Tous les cours</option>
            {courseOptions.map((courseName) => <option key={courseName} value={courseName}>{courseName}</option>)}
          </select>
        </label>
        <div className={styles.filterActions}>
          <button className={styles.applyFilters} type="submit">Appliquer</button>
          <Link className={styles.resetFilters} href={`/${slug}/dashboard`}>Réinitialiser</Link>
        </div>
      </form>

      <section className={styles.metrics} aria-label="Indicateurs principaux pour la journée sélectionnée">
        <MetricCard
          label="Effectif étudiant"
          value={summary.activeStudents}
          description="Dossiers actifs de l’établissement"
          index={0}
        />
        <MetricCard
          label="Présents"
          value={summary.presentStudents}
          description="Étudiants présents ou en retard"
          index={1}
        />
        <MetricCard
          label="Scans QR"
          value={summary.qrScans}
          description="Pointages enregistrés par scan"
          index={2}
        />
        <MetricCard
          label="Cours prévus"
          value={summary.plannedCourses}
          description="Cours programmés ce jour"
          index={3}
        />
      </section>

      <section className={styles.panel} aria-labelledby="attendance-title">
        <div className={styles.panelHeader}>
          <div>
            <p className={styles.panelEyebrow}>SUIVI QUOTIDIEN</p>
            <h2 className={styles.panelTitle} id="attendance-title">
              Registre des cours et présences
            </h2>
            <p className={styles.panelDescription}>
              Les indicateurs résument l’établissement pour la date choisie ; le registre ci-dessous applique les filtres de classe et de cours.
            </p>
          </div>
          <span className={isDemo ? styles.demoLabel : styles.liveLabel}>
            {isDemo ? "Données de démonstration" : "Données de l’établissement"}
          </span>
        </div>

        {summary.rows.length === 0 ? (
          <div className={styles.empty} role="status">
            {classFilter || courseFilter
              ? "Aucun cours ne correspond aux filtres sélectionnés."
              : "Aucun cours n’est programmé pour cette journée."}
          </div>
        ) : (
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Classe</th>
                  <th scope="col">Cours</th>
                  <th scope="col">Salle</th>
                  <th scope="col">Horaire</th>
                  <th scope="col">Présents</th>
                  <th scope="col">Absents</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((row) => (
                  <tr key={`${row.course}-${row.className}-${row.start}`}>
                    <td>{row.className}</td>
                    <td className={styles.courseName}>{row.course}</td>
                    <td>{row.room}</td>
                    <td className={styles.schedule}>{row.start}–{row.end}</td>
                    <td>
                      <strong className={styles.present}>{row.present}</strong>
                      {row.expected > 0 ? <span className={styles.denominator}> / {row.expected}</span> : null}
                    </td>
                    <td><strong className={styles.absent}>{row.absent}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className={styles.footnote}>
          Une présence correspond à un statut « présent » ou « retard ». Les absences sont celles explicitement saisies ; aucun étudiant n’est déclaré absent uniquement faute de scan. Les scans QR sont distingués des saisies manuelles.
        </p>
      </section>
    </div>
  );
}
