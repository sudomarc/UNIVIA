'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import styles from './DirectorDashboardPreview.module.css';

type CourseState = 'Terminé' | 'En cours' | 'À venir';
type AttendanceRow = {
  id: string; className: string; course: string; room: string;
  start: string; end: string; enrolled: number; present: number;
  absent: number | null; state: CourseState;
};

const DEMO_DATE = '2026-12-08';
const DEMO_ROWS: AttendanceRow[] = [
  { id: 'l1-gestion', className: 'Licence 1 Gestion', course: 'Comptabilité générale', room: 'A-201', start: '08:00', end: '10:00', enrolled: 82, present: 76, absent: 3, state: 'Terminé' },
  { id: 'l2-gestion', className: 'Licence 2 Gestion', course: 'Marketing fondamental', room: 'B-104', start: '09:00', end: '11:00', enrolled: 68, present: 61, absent: 4, state: 'Terminé' },
  { id: 'l1-droit', className: 'Licence 1 Droit', course: 'Introduction au droit', room: 'A-105', start: '10:00', end: '12:00', enrolled: 56, present: 51, absent: null, state: 'En cours' },
  { id: 'm1-finance', className: 'Master 1 Finance', course: 'Analyse financière', room: 'C-302', start: '13:00', end: '15:00', enrolled: 38, present: 0, absent: null, state: 'À venir' },
];

const NAV_GROUPS = [
  { label: 'Pilotage', items: [{ label: 'Vue générale', active: true, icon: 'overview' }, { label: 'Présences', icon: 'attendance' }, { label: 'Classes et cours', icon: 'classes' }] },
  { label: 'Établissement', items: [{ label: 'Élèves', icon: 'students' }, { label: 'Cartes QR', icon: 'cards' }, { label: 'Personnel', icon: 'team' }, { label: 'Rapports', icon: 'reports' }] },
];

function Icon({ name }: { name: string }) {
  const common = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true as const };
  switch (name) {
    case 'overview': return <svg {...common}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>;
    case 'attendance': return <svg {...common}><path d="M8 4h11a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h1" /><path d="m8 12 2 2 5-5M8 4V2h8v2" /></svg>;
    case 'classes': return <svg {...common}><path d="M3 20V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v15M3 20h18M8 7h8M8 11h8M8 15h4" /></svg>;
    case 'students': return <svg {...common}><circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v1" /></svg>;
    case 'cards': return <svg {...common}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 8h3v3H7zM14 8h3M14 12h3M7 15h3M14 16h3" /></svg>;
    case 'team': return <svg {...common}><circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1M17 8h4m-2-2v4" /></svg>;
    case 'reports': return <svg {...common}><path d="M4 19V5M4 19h17M7 15l4-4 3 2 5-6" /></svg>;
    default: return <svg {...common}><circle cx="12" cy="12" r="9" /></svg>;
  }
}

function formatNumber(value: number) {
  return new Intl.NumberFormat('fr-FR').format(value);
}

function exportCsv(rows: AttendanceRow[]) {
  const header = ['Classe', 'Cours', 'Salle', 'Début', 'Fin', 'Effectif', 'Présents', 'Absents', 'État'];
  const values = rows.map(row => [row.className, row.course, row.room, row.start, row.end, row.enrolled, row.present, row.absent ?? 'Non calculé', row.state]);
  const escapeCell = (value: string | number) => '"' + String(value).replace(/"/g, '""') + '"';
  const csv = [header, ...values].map(line => line.map(escapeCell).join(';')).join('\r\n');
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
  const [selectedClass, setSelectedClass] = useState('Toutes les classes');
  const [selectedState, setSelectedState] = useState('Tous les états');
  const [search, setSearch] = useState('');

  const rows = useMemo(() => {
    if (selectedDate !== DEMO_DATE) return [];
    const query = search.trim().toLocaleLowerCase('fr-FR');
    return DEMO_ROWS.filter(row => {
      const matchesClass = selectedClass === 'Toutes les classes' || row.className === selectedClass;
      const matchesState = selectedState === 'Tous les états' || row.state === selectedState;
      const matchesSearch = !query || [row.className, row.course, row.room].some(value => value.toLocaleLowerCase('fr-FR').includes(query));
      return matchesClass && matchesState && matchesSearch;
    });
  }, [search, selectedClass, selectedDate, selectedState]);

  const totals = useMemo(() => ({
    enrolled: rows.reduce((sum, row) => sum + row.enrolled, 0),
    present: rows.reduce((sum, row) => sum + row.present, 0),
    scans: rows.reduce((sum, row) => sum + row.present, 0),
    courses: rows.length,
    absent: rows.reduce((sum, row) => sum + (row.absent ?? 0), 0),
  }), [rows]);

  const dateLabel = selectedDate ? new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(selectedDate + 'T12:00:00')) : 'Date non sélectionnée';
  const clearFilters = () => {
    setSelectedDate(DEMO_DATE);
    setSelectedClass('Toutes les classes');
    setSelectedState('Tous les états');
    setSearch('');
  };

  return (
    <div className={styles.app}>
      <aside className={styles.sidebar}>
        <Link className={styles.brand} href="/demo/dashboard-directeur" aria-label="UNIVIA, vue générale">
          <span className={styles.brandMark}>U</span>
          <span className={styles.brandText}><strong>UNIVIA</strong><small>Gestion universitaire</small></span>
        </Link>
        <div className={styles.schoolContext}>
          <span className={styles.schoolLabel}>ÉTABLISSEMENT</span>
          <strong>Institut supérieur de démonstration</strong>
          <span className={styles.schoolYear}>Année académique 2026–2027</span>
        </div>
        <nav className={styles.navigation} aria-label="Navigation de démonstration">
          {NAV_GROUPS.map(group => (
            <div className={styles.navGroup} key={group.label}>
              <p className={styles.navHeading}>{group.label}</p>
              {group.items.map(item => (
                <div className={styles.navItem + (item.active ? ' ' + styles.navItemActive : '')} key={item.label} aria-current={item.active ? 'page' : undefined} title={item.label}>
                  <Icon name={item.icon} /><span>{item.label}</span>{item.active && <span className={styles.activeMarker} />}
                </div>
              ))}
            </div>
          ))}
        </nav>
        <div className={styles.sidebarFooter}>
          <div className={styles.demoIndicator}><span /> Environnement de démonstration</div>
          <div className={styles.profile}>
            <div className={styles.avatar}>D</div>
            <div className={styles.profileText}><strong>Direction</strong><span>Compte de démonstration</span></div>
          </div>
        </div>
      </aside>

      <div className={styles.workspace}>
        <header className={styles.topbar}>
          <div className={styles.breadcrumb}><span>Établissement</span><span className={styles.breadcrumbDivider}>/</span><strong>Vue générale</strong></div>
          <div className={styles.topbarRight}><span className={styles.dateContext}>{dateLabel}</span><span className={styles.topbarDivider} /><div className={styles.topbarAvatar}>D</div><span className={styles.topbarRole}>Direction</span></div>
        </header>

        <main className={styles.main}>
          <section className={styles.pageHeading}>
            <div><p className={styles.eyebrow}>PILOTAGE DE L&apos;ÉTABLISSEMENT</p><h1>Vue générale</h1><p className={styles.pageDescription}>Suivi des cours et des présences de la journée.</p></div>
            <button className={styles.primaryButton} type="button" onClick={() => exportCsv(rows)} disabled={rows.length === 0}><Icon name="reports" />Exporter le registre</button>
          </section>

          <section className={styles.filters} aria-label="Filtres du registre">
            <label className={styles.filterField}><span>Date</span><input type="date" value={selectedDate} onChange={event => setSelectedDate(event.target.value)} /></label>
            <label className={styles.filterField}><span>Classe</span><select value={selectedClass} onChange={event => setSelectedClass(event.target.value)}><option>Toutes les classes</option>{Array.from(new Set(DEMO_ROWS.map(row => row.className))).map(className => <option key={className}>{className}</option>)}</select></label>
            <label className={styles.filterField}><span>État du cours</span><select value={selectedState} onChange={event => setSelectedState(event.target.value)}><option>Tous les états</option><option>Terminé</option><option>En cours</option><option>À venir</option></select></label>
            <label className={styles.filterField + ' ' + styles.searchField}><span>Recherche</span><div className={styles.searchControl}><Icon name="students" /><input type="search" placeholder="Classe, cours ou salle" value={search} onChange={event => setSearch(event.target.value)} /></div></label>
            <button className={styles.resetButton} type="button" onClick={clearFilters}>Réinitialiser</button>
          </section>

          <section className={styles.kpiGrid} aria-label="Indicateurs de la journée">
            <article className={styles.kpi}><div className={styles.kpiTop}><span>Effectif concerné</span><span className={styles.kpiIcon}>E</span></div><strong>{formatNumber(totals.enrolled)}</strong><small>Élèves inscrits aux cours filtrés</small></article>
            <article className={styles.kpi}><div className={styles.kpiTop}><span>Présents</span><span className={styles.kpiIcon + ' ' + styles.kpiIconGreen}>P</span></div><strong>{formatNumber(totals.present)}</strong><small>Présences confirmées par le serveur</small></article>
            <article className={styles.kpi}><div className={styles.kpiTop}><span>Scans confirmés</span><span className={styles.kpiIcon + ' ' + styles.kpiIconBlue}>S</span></div><strong>{formatNumber(totals.scans)}</strong><small>Pointages enregistrés pour la sélection</small></article>
            <article className={styles.kpi}><div className={styles.kpiTop}><span>Cours prévus</span><span className={styles.kpiIcon + ' ' + styles.kpiIconAmber}>C</span></div><strong>{formatNumber(totals.courses)}</strong><small>Cours correspondant aux filtres</small></article>
          </section>

          <section className={styles.registerPanel}>
            <div className={styles.panelHeader}>
              <div><h2>Registre des présences</h2><p>Vue par classe et par cours · {rows.length} ligne{rows.length > 1 ? 's' : ''}</p></div>
              <div className={styles.panelLegend}><span><i className={styles.legendPresent} />Présent</span><span><i className={styles.legendAbsent} />Absent</span><span><i className={styles.legendPending} />En attente</span></div>
            </div>
            {rows.length > 0 ? (
              <div className={styles.tableScroll}>
                <table className={styles.registerTable}>
                  <thead><tr><th>Classe</th><th>Cours</th><th>Salle</th><th>Horaire</th><th className={styles.numeric}>Présents</th><th className={styles.numeric}>Absents</th><th>État du cours</th></tr></thead>
                  <tbody>{rows.map(row => (
                    <tr key={row.id}>
                      <td><strong>{row.className}</strong><small>{formatNumber(row.enrolled)} inscrits</small></td>
                      <td>{row.course}</td><td className={styles.roomCell}>{row.room}</td><td className={styles.timeCell}>{row.start} – {row.end}</td>
                      <td className={styles.numeric + ' ' + styles.presentCell}>{formatNumber(row.present)}</td>
                      <td className={styles.numeric + ' ' + (row.absent === null ? styles.pendingCell : styles.absentCell)}>{row.absent === null ? '—' : formatNumber(row.absent)}</td>
                      <td><span className={styles.state + ' ' + (row.state === 'Terminé' ? styles.stateDone : row.state === 'En cours' ? styles.stateLive : styles.stateUpcoming)}>{row.state}</span></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : (
              <div className={styles.emptyState}><strong>Aucun cours pour cette sélection</strong><span>Modifiez la date ou les filtres pour afficher le registre de démonstration.</span><button type="button" onClick={clearFilters}>Effacer les filtres</button></div>
            )}
            <div className={styles.panelFooter}><span>Données fictives, sans connexion à la production.</span><span>{formatNumber(totals.absent)} absence{totals.absent > 1 ? 's' : ''} confirmée{totals.absent > 1 ? 's' : ''} sur les cours terminés</span></div>
          </section>

          <section className={styles.bottomGrid}>
            <article className={styles.summaryPanel}>
              <div className={styles.summaryHeading}><div><h2>État des cours</h2><p>Répartition dans la sélection actuelle</p></div></div>
              <div className={styles.stateRows}>
                {(['Terminé', 'En cours', 'À venir'] as CourseState[]).map(state => {
                  const count = rows.filter(row => row.state === state).length;
                  const ratio = rows.length ? count / rows.length * 100 : 0;
                  return <div className={styles.stateRow} key={state}><span>{state}</span><div className={styles.progressTrack}><span className={state === 'Terminé' ? styles.progressDone : state === 'En cours' ? styles.progressLive : styles.progressUpcoming} style={{ width: ratio + '%' }} /></div><strong>{count}</strong></div>;
                })}
              </div>
            </article>
            <article className={styles.summaryPanel}>
              <div className={styles.summaryHeading}><div><h2>Règles de lecture</h2><p>Interprétation des statuts de présence</p></div></div>
              <ul className={styles.rulesList}>
                <li><span className={styles.ruleDotGreen} /><span><strong>Présent</strong> — pointage confirmé par le serveur.</span></li>
                <li><span className={styles.ruleDotRed} /><span><strong>Absent</strong> — uniquement après la fin du cours.</span></li>
                <li><span className={styles.ruleDotAmber} /><span><strong>En attente</strong> — absence non conclue ou cours non terminé.</span></li>
              </ul>
            </article>
          </section>

          <footer className={styles.footer}><span>UNIVIA · Espace de démonstration isolé</span><span>Maquette desktop · Données synthétiques</span></footer>
        </main>
      </div>
    </div>
  );
}
