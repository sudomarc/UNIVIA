import Link from "next/link";
import type { DirectorDashboardSummary } from "@/lib/director-dashboard";
import type { DirectorActions } from "@/lib/director-actions";
import styles from "./DirectorDashboardLive.module.css";

type Props = {
  slug: string;
  schoolName: string;
  date: string;
  isDemo: boolean;
  summary: DirectorDashboardSummary;
  actions: DirectorActions;
  finance: { collected: number; expenses: number; scheduledFees: number } | null;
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

function money(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
}

function ActionRow({
  count,
  title,
  subtitle,
  href,
}: {
  count: number;
  title: string;
  subtitle: string;
  href: string;
}) {
  return (
    <Link href={href} className={styles.actionRow} aria-label={`${count} ${title} \u2014 ${subtitle}`}>
      <div className={styles.actionCount}>{count.toLocaleString("fr-FR")}</div>
      <div className={styles.actionContent}>
        <div className={styles.actionTitle}>{title}</div>
        <div className={styles.actionSubtitle}>{subtitle}</div>
      </div>
      <svg
        className={styles.actionChevron}
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m9 18 6-6-6-6" />
      </svg>
    </Link>
  );
}

function EmptyActions() {
  return (
    <div className={styles.emptyActions}>
      <p>Rien \u00e0 traiter pour le moment.</p>
    </div>
  );
}

function IndicatorCard({
  label,
  value,
  description,
  href,
  accent,
}: {
  label: string;
  value: string | number;
  description: string;
  href: string;
  accent: 0 | 1 | 2 | 3;
}) {
  return (
    <Link href={href} className={styles.indicatorCard} data-accent={accent} aria-label={`${label}: ${value} \u2014 ${description}`}>
      <div className={styles.indicatorLabel}>{label}</div>
      <div className={styles.indicatorValue}>{value}</div>
      <div className={styles.indicatorDescription}>{description}</div>
    </Link>
  );
}

function CourseRowItem({
  row,
  hasAttendanceData,
}: {
  row: DirectorDashboardSummary["rows"][0];
  hasAttendanceData: boolean;
}) {
  const rate = row.expected > 0 ? Math.min(100, Math.round((row.present / row.expected) * 100)) : 0;

  return (
    <Link
      href={`#course-${row.course}-${row.className}-${row.start}`}
      className={styles.courseRow}
      aria-label={`${row.course}, ${row.className}, ${row.start}\u2013${row.end}`}
    >
      <div className={styles.courseMain}>
        <div className={styles.courseTitle}>{row.course}</div>
        <div className={styles.courseMeta}>
          <span>{row.className}</span>
          <span>{row.room}</span>
          <span>{row.start}\u2013{row.end}</span>
        </div>
      </div>
      <div className={styles.courseAttendance}>
        {hasAttendanceData && row.expected > 0 ? (
          <>
            <div className={styles.progressTrack} role="progressbar" aria-label={`Pr\u00e9sence ${row.course}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={rate}>
              <div className={styles.progressFill} style={{ width: `${rate}%` }} />
            </div>
            <span className={styles.progressValue}>{row.present} / {row.expected}</span>
          </>
        ) : (
          <span className={styles.upcoming}>\u00c0 venir</span>
        )}
      </div>
    </Link>
  );
}

function EmptyCourses() {
  return (
    <div className={styles.emptyCourses}>
      <p>Aucun cours n\u2019est programm\u00e9 pour cette journ\u00e9e.</p>
    </div>
  );
}

export default function DirectorDashboardLive({
  slug,
  date,
  isDemo,
  summary,
  actions,
  finance,
  classOptions,
  courseOptions,
  classFilter,
  courseFilter,
}: Props) {
  const hasAttendanceData = summary.rows.some((row) => row.present > 0 || row.absent > 0);
  const visibleRows = summary.rows;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>DIRECTION \u00b7 PILOTAGE</p>
          <h1 className={styles.title}>Accueil Direction</h1>
          <p className={styles.subtitle}>
            Vue d\u2019action pour piloter l\u2019\u00e9tablissement au quotidien.
          </p>
        </div>
        <div className={styles.dateBlock}>
          <span className={styles.dateLabel}>Journ\u00e9e scolaire s\u00e9lectionn\u00e9e</span>
          <time dateTime={date}>{formatSchoolDate(date)}</time>
          <span className={styles.timezone}>Fuseau horaire : Africa/Conakry</span>
        </div>
      </header>

      <form className={styles.filters} action={`/${slug}/dashboard`} method="get">
        <label className={styles.filterField}>
          <span>Date</span>
          <input className={styles.filterControl} type="date" name="date" defaultValue={date} />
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
          <Link className={styles.resetFilters} href={`/${slug}/dashboard`}>R\u00e9initialiser</Link>
        </div>
      </form>

      {/* BLOC 1 : \u00c0 traiter aujourd'hui \u2014 EN PREMIER */}
      <section className={styles.section} aria-labelledby="actions-title">
        <header className={styles.sectionHeader}>
          <div>
            <p className={styles.sectionEyebrow}>ACTIONS</p>
            <h2 className={styles.sectionTitle} id="actions-title">\u00c0 traiter aujourd\u2019hui</h2>
          </div>
          {isDemo ? (
            <span className={styles.demoLabel}>Donn\u00e9es de d\u00e9monstration</span>
          ) : (
            <span className={styles.liveLabel}>Donn\u00e9es de l\u2019\u00e9tablissement</span>
          )}
        </header>
        <div className={styles.actionsList}>
          {actions.items.length > 0 ? (
            actions.items.map((item) => (
              <ActionRow key={item.title} {...item} />
            ))
          ) : (
            <EmptyActions />
          )}
        </div>
      </section>

      {/* MAIN GRID : Left column (Aujourd'hui) + Right column (Indicateurs + Activit\u00e9 r\u00e9cente) */}
      <div className={styles.mainGrid}>
        {/* COLONNE GAUCHE : Aujourd'hui \u2014 cours du jour avec barre de pr\u00e9sence */}
        <section className={styles.section} aria-labelledby="today-title">
          <header className={styles.sectionHeader}>
            <div>
              <p className={styles.sectionEyebrow}>SUIVI QUOTIDIEN</p>
              <h2 className={styles.sectionTitle} id="today-title">Aujourd\u2019hui</h2>
              <p className={styles.sectionDescription}>
                Cours programm\u00e9s et pr\u00e9sence en temps r\u00e9el pour la journ\u00e9e s\u00e9lectionn\u00e9e.
              </p>
            </div>
          </header>
          <div className={styles.coursesList} role="list" aria-label="Cours du jour">
            {visibleRows.length > 0 ? (
              visibleRows.map((row) => (
                <CourseRowItem key={`${row.course}-${row.className}-${row.start}`} row={row} hasAttendanceData={hasAttendanceData} />
              ))
            ) : (
              <EmptyCourses />
            )}
          </div>
          <p className={styles.footnote}>
            Une pr\u00e9sence correspond \u00e0 un statut \u00ab pr\u00e9sent \u00bb ou \u00ab retard \u00bb. Les absences sont celles explicitement saisies ;
            aucun \u00e9l\u00e8ve n\u2019est d\u00e9clar\u00e9 absent uniquement faute de scan. \u00ab \u00c0 venir \u00bb signifie qu\u2019aucun pointage n\u2019a encore \u00e9t\u00e9 enregistr\u00e9 pour ce cours.
          </p>
        </section>

        {/* COLONNE DROITE : 4 indicateurs + Activit\u00e9 r\u00e9cente */}
        <aside className={styles.sidebar} aria-labelledby="indicators-title">
          <section className={styles.indicatorsSection} aria-labelledby="indicators-title">
            <header className={styles.sectionHeader}>
              <div>
                <p className={styles.sectionEyebrow}>INDICATEURS</p>
                <h2 className={styles.sectionTitle} id="indicators-title">Rep\u00e8res cl\u00e9s</h2>
              </div>
            </header>
            <div className={styles.indicatorsGrid}>
              <IndicatorCard
                label="Effectif"
                value={summary.activeStudents.toLocaleString("fr-FR")}
                description="Dossiers \u00e9l\u00e8ves actifs"
                href={`/${slug}/students`}
                accent={0}
              />
              <IndicatorCard
                label="Pr\u00e9sence du jour"
                value={summary.presentStudents > 0 && summary.activeStudents > 0
                  ? `${Math.round((summary.presentStudents / summary.activeStudents) * 100)}%`
                  : "\u2014"}
                description={`${summary.presentStudents} \u00e9l\u00e8ves pr\u00e9sents sur ${summary.activeStudents}`}
                href={`/${slug}/attendance?date=${date}`}
                accent={1}
              />
              <IndicatorCard
                label="Encaissements du mois"
                value={finance ? money(finance.collected) : "\u2014"}
                description={finance ? `Total encaiss\u00e9 ce mois` : "Donn\u00e9es financi\u00e8res non disponibles"}
                href={`/${slug}/accounting`}
                accent={2}
              />
              <IndicatorCard
                label="Cours du jour"
                value={summary.plannedCourses.toLocaleString("fr-FR")}
                description="Cours programm\u00e9s ce jour"
                href={`/${slug}/classes`}
                accent={3}
              />
            </div>
          </section>

          {/* Activit\u00e9 r\u00e9cente \u2014 seulement si une source existe (placeholder pour l'instant) */}
          {/* TODO: Brancher sur une vraie source d'activit\u00e9 (notifications, audit logs, etc.) */}
        </aside>
      </div>
    </div>
  );
}