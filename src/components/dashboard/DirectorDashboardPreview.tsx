'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import styles from './DirectorDashboardPreview.module.css';

type AttendanceRow = {
  id: string;
  className: string;
  course: string;
  room: string;
  start: string;
  end: string;
  enrolled: number;
  present: number;
  scans: number;
  absent: number | null;
};

type IconName =
  | 'home'
  | 'absence'
  | 'academic'
  | 'students'
  | 'qr'
  | 'school'
  | 'wallet'
  | 'users'
  | 'check'
  | 'scan'
  | 'calendar'
  | 'bell'
  | 'chevron'
  | 'refresh'
  | 'download';

const DEMO_DATE = '2026-12-08';

const DEMO_ROWS: AttendanceRow[] = [
  {
    id: 'l1-gestion',
    className: 'Licence 1 Gestion',
    course: 'Comptabilité générale',
    room: 'A-201',
    start: '08:00',
    end: '10:00',
    enrolled: 47,
    present: 39,
    scans: 40,
    absent: 4,
  },
  {
    id: 'l2-gestion',
    className: 'Licence 2 Gestion',
    course: 'Marketing fondamental',
    room: 'B-104',
    start: '09:00',
    end: '11:00',
    enrolled: 52,
    present: 44,
    scans: 44,
    absent: 5,
  },
  {
    id: 'l1-droit',
    className: 'Licence 1 Droit',
    course: 'Introduction au droit',
    room: 'A-105',
    start: '10:00',
    end: '12:00',
    enrolled: 64,
    present: 58,
    scans: 58,
    absent: null,
  },
  {
    id: 'm1-finance',
    className: 'Master 1 Finance',
    course: 'Analyse financière',
    room: 'C-302',
    start: '13:00',
    end: '15:00',
    enrolled: 35,
    present: 0,
    scans: 0,
    absent: null,
  },
];

const NAV_GROUPS: {
  label?: string;
  items: { label: string; icon: IconName; active?: boolean }[];
}[] = [
  {
    items: [
      { label: 'Vue générale', icon: 'home', active: true },
      { label: 'Absences', icon: 'absence' },
    ],
  },
  {
    label: 'Gestion académique',
    items: [
      { label: 'Classes & cours', icon: 'academic' },
      { label: 'Élèves', icon: 'students' },
    ],
  },
  {
    items: [
      { label: 'Cartes QR', icon: 'qr' },
      { label: 'Scolarité', icon: 'school' },
      { label: 'Comptabilité', icon: 'wallet' },
    ],
  },
];

function Icon({ name, className }: { name: IconName; className?: string }) {
  const shapes: Record<IconName, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
    absence: <><circle cx="12" cy="12" r="9" /><path d="m8 8 8 8M16 8l-8 8" /></>,
    academic: <><path d="m2 9 10-5 10 5-10 5L2 9Z" /><path d="M6 11v5c3.5 2.5 8.5 2.5 12 0v-5M22 9v6" /></>,
    students: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1H3Z" /><path d="M16 5.5a3 3 0 0 1 0 5.8M18 14a5 5 0 0 1 3 5v1h-3" /></>,
    qr: <><path d="M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zM19 15h2v2h-2zM15 19h6M19 19v2" /><path d="M11 3v3M11 9h2M3 11h3M9 11v2M11 15h2" /></>,
    school: <><path d="M3 21h18M5 21V8h14v13M3 8l9-5 9 5M9 12h2M13 12h2M9 16h2M13 16h2" /></>,
    wallet: <><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M3 9h18M16 14h5M7 6V4h12" /><circle cx="16" cy="14" r=".7" /></>,
    users: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1H3Z" /><path d="M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 5v1h-3" /></>,
    check: <><path d="m5 12 4 4L19 6" /></>,
    scan: <><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 12h8M12 8v8" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18M8 14h2M14 14h2M8 17h2" /></>,
    bell: <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
    chevron: <><path d="m9 18 6-6-6-6" /></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M5.5 9a7 7 0 0 1 12-2L20 12M4 12l2.5 5a7 7 0 0 0 12-2" /></>,
    download: <><path d="M12 3v12M7 10l5 5 5-5M4 19v2h16v-2" /></>,
  };

  return (
    <svg
      aria-hidden="true"
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {shapes[name]}
    </svg>
  );
}

function formatNumber(value: number) {
  return new Intl.NumberFormat('fr-FR').format(value);
}

function exportCsv(rows: AttendanceRow[]) {
  const header = ['Classe', 'Cours', 'Salle', 'Horaire', 'Présents', 'Absents'];
  const values = rows.map((row) => [
    row.className,
    row.course,
    row.room,
    `${row.start} – ${row.end}`,
    row.present,
    row.absent ?? 'En attente',
  ]);
  const escapeCell = (value: string | number) =>
    '"' + String(value).replace(/"/g, '""') + '"';
  const csv = [header, ...values]
    .map((line) => line.map(escapeCell).join(';'))
    .join('\r\n');
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'univia-registre-presences-demo.csv';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function DirectorDashboardPreview() {
  const [selectedDate, setSelectedDate] = useState(DEMO_DATE);
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedCourse, setSelectedCourse] = useState('');
  const [refreshMessage, setRefreshMessage] = useState('');

  const classes = useMemo(
    () => Array.from(new Set(DEMO_ROWS.map((row) => row.className))),
    [],
  );
  const courses = useMemo(
    () => Array.from(new Set(DEMO_ROWS.map((row) => row.course))),
    [],
  );

  const rows = useMemo(() => {
    if (selectedDate !== DEMO_DATE) return [];
    return DEMO_ROWS.filter((row) => {
      const matchesClass = !selectedClass || row.className === selectedClass;
      const matchesCourse = !selectedCourse || row.course === selectedCourse;
      return matchesClass && matchesCourse;
    });
  }, [selectedClass, selectedCourse, selectedDate]);

  const totals = useMemo(
    () => ({
      enrolled: rows.reduce((sum, row) => sum + row.enrolled, 0),
      present: rows.reduce((sum, row) => sum + row.present, 0),
      scans: rows.reduce((sum, row) => sum + row.scans, 0),
      courses: rows.length,
    }),
    [rows],
  );

  const dateLabel = selectedDate
    ? new Intl.DateTimeFormat('fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(new Date(selectedDate + 'T12:00:00'))
    : 'Date non sélectionnée';

  const clearFilters = () => {
    setSelectedDate(DEMO_DATE);
    setSelectedClass('');
    setSelectedCourse('');
    setRefreshMessage('');
  };

  const refreshDemo = () => {
    setRefreshMessage(
      'Données de démonstration actualisées à ' +
        new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date()),
    );
  };

  const attendanceRate = totals.enrolled
    ? Math.round((totals.present / totals.enrolled) * 100)
    : 0;

  return (
    <div className={styles.app}>
      <aside className={styles.sidebar}>
        <Link
          className={styles.brand}
          href="/demo/dashboard-directeur"
          aria-label="UNIVIA, vue générale"
        >
          <span className={styles.brandMark}>U</span>
          <span className={styles.brandText}>
            <strong>UNIVIA</strong>
            <small>Gestion universitaire</small>
          </span>
        </Link>

        <nav className={styles.navigation} aria-label="Navigation de la maquette">
          {NAV_GROUPS.map((group, index) => (
            <div className={styles.navGroup} key={group.label ?? index}>
              {group.label && <p className={styles.navHeading}>{group.label}</p>}
              {group.items.map((item) => (
                <div
                  className={
                    styles.navItem + (item.active ? ' ' + styles.navItemActive : '')
                  }
                  key={item.label}
                  aria-current={item.active ? 'page' : undefined}
                >
                  <Icon name={item.icon} className={styles.navIcon} />
                  <span>{item.label}</span>
                  {item.active && <span className={styles.activeMarker} />}
                </div>
              ))}
            </div>
          ))}
        </nav>

        <div className={styles.schoolCard}>
          <span className={styles.schoolIcon}><Icon name="school" /></span>
          <span className={styles.schoolText}>
            <strong>Établissement actif</strong>
            <small>Conakry, Guinée</small>
          </span>
        </div>
      </aside>

      <div className={styles.workspace}>
        <header className={styles.topbar}>
          <div className={styles.breadcrumb}>
            <span>Établissement</span>
            <span className={styles.breadcrumbDivider}>/</span>
            <strong>Vue générale</strong>
          </div>
          <div className={styles.topbarRight}>
            <span className={styles.dateContext}>{dateLabel}</span>
            <span className={styles.topbarDivider} />
            <div className={styles.notification} aria-label="Notifications, 3 éléments">
              <Icon name="bell" />
              <span>3</span>
            </div>
            <div className={styles.profile}>
              <span className={styles.avatar}>AD</span>
              <span className={styles.profileText}>
                <strong>Admin</strong>
                <small>Direction</small>
              </span>
              <Icon name="chevron" className={styles.profileChevron} />
            </div>
          </div>
        </header>

        <main className={styles.main}>
          <section className={styles.pageHeading}>
            <div>
              <h1>Vue générale</h1>
              <p>Suivi des présences en temps réel.</p>
            </div>
          </section>

          <section className={styles.filters} aria-label="Filtres du registre">
            <label className={styles.filterField}>
              <span>Date</span>
              <span className={styles.filterControl}>
                <Icon name="calendar" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(event) => setSelectedDate(event.target.value)}
                />
              </span>
            </label>

            <label className={styles.filterField}>
              <span>Classe</span>
              <span className={styles.filterControl}>
                <Icon name="academic" />
                <select
                  value={selectedClass}
                  onChange={(event) => setSelectedClass(event.target.value)}
                >
                  <option value="">Toutes les classes</option>
                  {classes.map((className) => (
                    <option key={className} value={className}>
                      {className}
                    </option>
                  ))}
                </select>
                <Icon name="chevron" className={styles.selectChevron} />
              </span>
            </label>

            <label className={styles.filterField}>
              <span>Cours</span>
              <span className={styles.filterControl}>
                <Icon name="academic" />
                <select
                  value={selectedCourse}
                  onChange={(event) => setSelectedCourse(event.target.value)}
                >
                  <option value="">Tous les cours</option>
                  {courses.map((course) => (
                    <option key={course} value={course}>
                      {course}
                    </option>
                  ))}
                </select>
                <Icon name="chevron" className={styles.selectChevron} />
              </span>
            </label>

            <button className={styles.refreshButton} type="button" onClick={refreshDemo}>
              <Icon name="refresh" />
              Actualiser
            </button>
          </section>

          {refreshMessage && <p className={styles.refreshMessage} role="status">{refreshMessage}</p>}

          <section className={styles.kpiGrid} aria-label="Indicateurs de la journée">
            <article className={styles.kpi}>
              <span className={styles.kpiIcon + ' ' + styles.kpiIconNavy}><Icon name="users" /></span>
              <div className={styles.kpiText}>
                <span>Effectif</span>
                <strong>{formatNumber(totals.enrolled)}</strong>
                <small>élèves inscrits</small>
              </div>
            </article>
            <article className={styles.kpi + ' ' + styles.kpiPresent}>
              <span className={styles.kpiIcon + ' ' + styles.kpiIconGreen}><Icon name="check" /></span>
              <div className={styles.kpiText}>
                <span>Présents</span>
                <strong>{formatNumber(totals.present)}</strong>
                <small>{attendanceRate}% de l’effectif</small>
              </div>
            </article>
            <article className={styles.kpi + ' ' + styles.kpiScans}>
              <span className={styles.kpiIcon + ' ' + styles.kpiIconAmber}><Icon name="scan" /></span>
              <div className={styles.kpiText}>
                <span>Scans</span>
                <strong>{formatNumber(totals.scans)}</strong>
                <small>aujourd’hui</small>
              </div>
            </article>
            <article className={styles.kpi + ' ' + styles.kpiCourses}>
              <span className={styles.kpiIcon + ' ' + styles.kpiIconBlue}><Icon name="calendar" /></span>
              <div className={styles.kpiText}>
                <span>Cours prévus</span>
                <strong>{formatNumber(totals.courses)}</strong>
                <small>ce jour</small>
              </div>
            </article>
          </section>

          <section className={styles.registerPanel}>
            <div className={styles.panelHeader}>
              <div>
                <h2>Registre de présence</h2>
                <p>{rows.length} cours correspondant aux filtres</p>
              </div>
              <button
                className={styles.exportButton}
                type="button"
                onClick={() => exportCsv(rows)}
                disabled={rows.length === 0}
              >
                <Icon name="download" />
                Exporter CSV
              </button>
            </div>

            {rows.length > 0 ? (
              <div className={styles.tableScroll}>
                <table className={styles.registerTable}>
                  <thead>
                    <tr>
                      <th>Classe</th>
                      <th>Cours</th>
                      <th>Salle</th>
                      <th>Horaire</th>
                      <th className={styles.numeric}>Présents</th>
                      <th className={styles.numeric}>Absents</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id}>
                        <td>{row.className}</td>
                        <td className={styles.courseCell}>{row.course}</td>
                        <td>{row.room}</td>
                        <td className={styles.timeCell}>
                          {row.start} – {row.end}
                        </td>
                        <td className={styles.numeric}>
                          <span className={styles.statusPill + ' ' + styles.statusPresent}>
                            <Icon name="check" />
                            Présent ({formatNumber(row.present)})
                          </span>
                        </td>
                        <td className={styles.numeric}>
                          {row.absent === null ? (
                            <span className={styles.statusPill + ' ' + styles.statusPending}>
                              En attente
                            </span>
                          ) : (
                            <span className={styles.statusPill + ' ' + styles.statusAbsent}>
                              <span className={styles.crossMark}>×</span>
                              Absent ({formatNumber(row.absent)})
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className={styles.emptyState}>
                Aucun cours pour cette sélection.
              </div>
            )}
          </section>
          <p className={styles.demoNote}>Maquette de présentation · Données synthétiques · Aucune donnée de production</p>
        </main>
      </div>
    </div>
  );
}
