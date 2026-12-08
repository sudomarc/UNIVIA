import type { DirectorDashboardSummary } from "@/lib/director-dashboard";
import styles from "./DirectorDashboardLive.module.css";

type Props = {
  schoolName: string;
  date: string;
  isDemo: boolean;
  summary: DirectorDashboardSummary;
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

export default function DirectorDashboardLive({ schoolName, date, isDemo, summary }: Props) {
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
          <span className={styles.dateLabel}>Journée scolaire</span>
          <time dateTime={date}>{formatSchoolDate(date)}</time>
          <span className={styles.timezone}>Fuseau horaire : Africa/Conakry</span>
        </div>
      </header>

      <section className={styles.metrics} aria-label="Indicateurs principaux">
        <MetricCard
          label="Effectif étudiant"
          value={summary.activeStudents}
          description="Dossiers actifs"
          index={0}
        />
        <MetricCard
          label="Présents"
          value={summary.presentStudents}
          description="Étudiants présents ou en retard aujourd'hui"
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
          description="Cours programmés aujourd'hui"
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
              Pointages enregistrés par cours, rapportés à l’effectif actif de chaque classe. Les données nominatives restent dans les dossiers autorisés.
            </p>
          </div>
          <span className={styles.liveLabel}>{isDemo ? "Données de démonstration" : "Données de l’établissement"}</span>
        </div>

        {summary.rows.length === 0 ? (
          <div className={styles.empty} role="status">
            Aucun cours n’est programmé pour cette journée.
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
                  <th scope="col">Présents / effectif</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((row) => {
                  const percentage = row.expected > 0
                    ? Math.min(100, Math.round((row.present / row.expected) * 100))
                    : 0;
                  return (
                    <tr key={`${row.course}-${row.className}-${row.start}`}>
                      <td>{row.className}</td>
                      <td className={styles.courseName}>{row.course}</td>
                      <td>{row.room}</td>
                      <td className={styles.schedule}>{row.start}–{row.end}</td>
                      <td><strong className={styles.present}>{row.present}</strong>{row.expected > 0 ? <span className={styles.denominator}> / {row.expected}</span> : null}</td>
                      <td><strong className={styles.absent}>{row.absent}</strong></td>
                      <td>
                        {row.expected > 0 ? (
                          <div className={styles.progressCell}>
                            <span className={styles.progressTrack} role="progressbar" aria-label={`Présences enregistrées sur l’effectif actif pour ${row.course}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage}>
                              <span className={styles.progressFill} style={{ width: `${percentage}%` }} />
                            </span>
                            <span className={styles.progressValue}>{percentage} %</span>
                          </div>
                        ) : (
                          <span className={styles.unavailable}>Effectif indisponible</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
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
