'use client';

import { useMemo, useState } from 'react';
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

const DEMO_DATE = '2026-12-08';

const DEMO_ROWS: AttendanceRow[] = [
  {
    id: 'l1-gestion',
    className: 'Licence 1 Gestion',
    course: 'Comptabilité générale',
    room: 'A-201',
    start: '08:00',
    end: '10:00',
    enrolled: 82,
    present: 76,
    scans: 76,
    absent: 3,
  },
  {
    id: 'l2-gestion',
    className: 'Licence 2 Gestion',
    course: 'Marketing fondamental',
    room: 'B-104',
    start: '09:00',
    end: '11:00',
    enrolled: 68,
    present: 61,
    scans: 61,
    absent: 4,
  },
  {
    id: 'l1-droit',
    className: 'Licence 1 Droit',
    course: 'Introduction au droit',
    room: 'A-105',
    start: '10:00',
    end: '12:00',
    enrolled: 56,
    present: 51,
    scans: 51,
    absent: null,
  },
  {
    id: 'm1-finance',
    className: 'Master 1 Finance',
    course: 'Analyse financière',
    room: 'C-302',
    start: '13:00',
    end: '15:00',
    enrolled: 38,
    present: 0,
    scans: 0,
    absent: null,
  },
];

const NAV_GROUPS: { label: string; items: { label: string; active?: boolean }[] }[] = [
  {
    label: 'Pilotage',
    items: [{ label: 'Vue générale', active: true }],
  },
  {
    label: 'Gestion académique',
    items: [{ label: 'Classes & cours' }, { label: 'Élèves' }],
  },
  {
    label: 'Présences',
    items: [{ label: 'Suivi des présences' }],
  },
];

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
    row.absent ?? 'Non calculé',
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
  };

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

        <div className={styles.schoolContext}>
          <span className={styles.schoolLabel}>ÉTABLISSEMENT</span>
          <strong>Institut supérieur de démonstration</strong>
          <span className={styles.schoolYear}>Année académique 2026–2027</span>
        </div>

        <nav className={styles.navigation} aria-label="Navigation de la maquette">
          {NAV_GROUPS.map((group) => (
            <div className={styles.navGroup} key={group.label}>
              <p className={styles.navHeading}>{group.label}</p>
              {group.items.map((item) => (
                <div
                  className={
                    styles.navItem + (item.active ? ' ' + styles.navItemActive : '')
                  }
                  key={item.label}
                  aria-current={item.active ? 'page' : undefined}
                >
                  <span>{item.label}</span>
                  {item.active && <span className={styles.activeMarker} />}
                </div>
              ))}
            </div>
          ))}
        </nav>

        <div className={styles.sidebarFooter}>
          <span>Maquette · Données fictives</span>
          <div className={styles.profile}>
            <span className={styles.avatar}>D</span>
            <span className={styles.profileText}>
              <strong>Direction</strong>
              <small>Compte de démonstration</small>
            </span>
          </div>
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
            <span className={styles.topbarRole}>Direction</span>
          </div>
        </header>

        <main className={styles.main}>
          <section className={styles.pageHeading}>
            <div>
              <h1>Vue générale</h1>
              <p>Suivi des cours et des présences de la journée.</p>
            </div>
          </section>

          <section className={styles.filters} aria-label="Filtres du registre">
            <label className={styles.filterField}>
              <span>Date</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(event) => setSelectedDate(event.target.value)}
              />
            </label>

            <label className={styles.filterField}>
              <span>Classe</span>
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
            </label>

            <label className={styles.filterField}>
              <span>Cours</span>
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
            </label>

            <button className={styles.resetButton} type="button" onClick={clearFilters}>
              Réinitialiser
            </button>
          </section>

          <section className={styles.kpiGrid} aria-label="Indicateurs de la journée">
            <article className={styles.kpi}>
              <span>Effectif</span>
              <strong>{formatNumber(totals.enrolled)}</strong>
            </article>
            <article className={styles.kpi}>
              <span>Présents</span>
              <strong>{formatNumber(totals.present)}</strong>
            </article>
            <article className={styles.kpi}>
              <span>Scans</span>
              <strong>{formatNumber(totals.scans)}</strong>
            </article>
            <article className={styles.kpi}>
              <span>Cours prévus</span>
              <strong>{formatNumber(totals.courses)}</strong>
            </article>
          </section>

          <section className={styles.registerPanel}>
            <div className={styles.panelHeader}>
              <div>
                <h2>Registre des présences</h2>
                <p>{rows.length} cours correspondant aux filtres</p>
              </div>
              <button
                className={styles.exportButton}
                type="button"
                onClick={() => exportCsv(rows)}
                disabled={rows.length === 0}
              >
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
                        <td className={styles.numeric + ' ' + styles.presentCell}>
                          {formatNumber(row.present)}
                        </td>
                        <td
                          className={
                            styles.numeric +
                            ' ' +
                            (row.absent === null ? styles.pendingCell : styles.absentCell)
                          }
                        >
                          {row.absent === null ? '—' : formatNumber(row.absent)}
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
        </main>
      </div>
    </div>
  );
}
