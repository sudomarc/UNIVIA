'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import styles from './DirectorDashboardPreview.module.css';
import UniviaLogo from "@/components/brand/UniviaLogo";
import { DashboardInsights } from './DashboardInsights';
import { DashboardSectionCharts } from './DashboardSectionCharts';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';

/**
 * Aperçu multi-profils du tableau de bord direction (démo, données fictives).
 * Même langage que la démo refondue : « Aujourd’hui » d’abord, grand titre
 * court, listes groupées, actions secondaires en menus contextuels.
 */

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

type SectionId =
  | 'overview'
  | 'absences'
  | 'academic'
  | 'students-qr'
  | 'school-life'
  | 'accounting'
  | 'profile'
  | 'settings'
  | 'subscription'
  | 'notifications'
  | 'team'
  | 'reports'
  | 'exams'
  | 'scanner'
  | 'platform-schools'
  | 'platform-accounts'
  | 'platform-subscriptions'
  | 'platform-activity';

type RoleId = 'platform_admin' | 'school_admin' | 'registrar' | 'accountant' | 'attendance_agent';
type PlanId = 'essential' | 'professional' | 'enterprise';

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
  | 'download'
  | 'account'
  | 'settings'
  | 'subscription'
  | 'platform';

const DEMO_DATE = '2026-12-08';

const MODULE_LABELS: Record<string, string> = { academic: 'Académique', attendance: 'Présences', 'school-life': 'Scolarité', team: 'Équipe', accounting: 'Comptabilité', exams: 'Examens', reports: 'Rapports' };

const ROLE_PROFILES: Record<RoleId, { label: string; short: string; initials: string; description: string; school: string }> = {
  platform_admin: { label: 'Super Admin plateforme', short: 'Super Admin', initials: 'SA', description: 'Établissements, accès, abonnements.', school: 'Plateforme UNIVIA' },
  school_admin: { label: 'Administrateur d’établissement', short: 'Administration', initials: 'AD', description: 'Équipe, configuration, supervision.', school: 'Université de démonstration' },
  registrar: { label: 'Responsable scolarité', short: 'Scolarité', initials: 'SC', description: 'Dossiers, inscriptions, organisation.', school: 'Université de démonstration' },
  accountant: { label: 'Comptable / responsable financier', short: 'Comptabilité', initials: 'CO', description: 'Frais, règlements, reçus.', school: 'Université de démonstration' },
  attendance_agent: { label: 'Agent de pointage', short: 'Pointage', initials: 'AP', description: 'Pointage QR, synchronisations.', school: 'Université de démonstration' },
};

const PLAN_PROFILES: Record<PlanId, { label: string; description: string; modules: string[]; quotas: { users: string; students: string; storage: string } }> = {
  essential: { label: 'Essentiel', description: 'Socle de gestion et présence.', modules: ['academic', 'attendance', 'school-life'], quotas: { users: '5', students: '500', storage: '2 Go' } },
  professional: { label: 'Professionnel', description: 'Gestion académique étendue et pilotage.', modules: ['academic', 'attendance', 'school-life', 'team', 'accounting', 'exams', 'reports'], quotas: { users: '25', students: '2 500', storage: '20 Go' } },
  enterprise: { label: 'Établissement+', description: 'Tous les modules de cette maquette.', modules: ['academic', 'attendance', 'school-life', 'team', 'accounting', 'exams', 'reports'], quotas: { users: 'Illimité', students: 'Illimité', storage: '100 Go' } },
};

const ROLE_SECTIONS: Record<RoleId, SectionId[]> = {
  platform_admin: ['overview', 'platform-schools', 'platform-accounts', 'platform-subscriptions', 'platform-activity'],
  school_admin: ['overview', 'absences', 'academic', 'students-qr', 'school-life', 'team', 'reports'],
  registrar: ['overview', 'absences', 'academic', 'students-qr', 'school-life', 'exams', 'reports'],
  accountant: ['overview', 'school-life', 'accounting', 'reports'],
  attendance_agent: ['overview', 'absences', 'scanner'],
};

type NavItem = { label: string; section: SectionId; icon: IconName };
type NavGroup = { title: string | null; items: NavItem[] };

/** « Aujourd’hui » d’abord, le reste groupé par domaine, libellés courts. */
const ROLE_NAV: Record<RoleId, NavGroup[]> = {
  platform_admin: [
    { title: null, items: [{ label: 'Aujourd’hui', section: 'overview', icon: 'home' }] },
    {
      title: 'Plateforme',
      items: [
        { label: 'Établissements', section: 'platform-schools', icon: 'platform' },
        { label: 'Comptes', section: 'platform-accounts', icon: 'users' },
        { label: 'Abonnements', section: 'platform-subscriptions', icon: 'subscription' },
        { label: 'Activité', section: 'platform-activity', icon: 'check' },
      ],
    },
  ],
  school_admin: [
    { title: null, items: [{ label: 'Aujourd’hui', section: 'overview', icon: 'home' }] },
    {
      title: 'Établissement',
      items: [
        { label: 'Absences', section: 'absences', icon: 'absence' },
        { label: 'Classes & cours', section: 'academic', icon: 'academic' },
        { label: 'Élèves', section: 'students-qr', icon: 'students' },
        { label: 'Scolarité', section: 'school-life', icon: 'school' },
      ],
    },
    {
      title: 'Gestion',
      items: [
        { label: 'Équipe', section: 'team', icon: 'users' },
        { label: 'Rapports', section: 'reports', icon: 'check' },
      ],
    },
  ],
  registrar: [
    { title: null, items: [{ label: 'Aujourd’hui', section: 'overview', icon: 'home' }] },
    {
      title: 'Établissement',
      items: [
        { label: 'Élèves', section: 'students-qr', icon: 'students' },
        { label: 'Classes & cours', section: 'academic', icon: 'academic' },
        { label: 'Scolarité', section: 'school-life', icon: 'school' },
        { label: 'Absences', section: 'absences', icon: 'absence' },
      ],
    },
    {
      title: 'Gestion',
      items: [
        { label: 'Examens', section: 'exams', icon: 'calendar' },
        { label: 'Rapports', section: 'reports', icon: 'check' },
      ],
    },
  ],
  accountant: [
    { title: null, items: [{ label: 'Aujourd’hui', section: 'overview', icon: 'home' }] },
    {
      title: 'Gestion',
      items: [
        { label: 'Frais', section: 'school-life', icon: 'school' },
        { label: 'Comptabilité', section: 'accounting', icon: 'wallet' },
        { label: 'Rapports', section: 'reports', icon: 'check' },
      ],
    },
  ],
  attendance_agent: [
    { title: null, items: [{ label: 'Aujourd’hui', section: 'overview', icon: 'home' }] },
    {
      title: 'Pointage',
      items: [
        { label: 'Scanner QR', section: 'scanner', icon: 'scan' },
        { label: 'Absences', section: 'absences', icon: 'absence' },
      ],
    },
  ],
};

const DEMO_ROWS: AttendanceRow[] = [
  { id: 'l1-gestion', className: 'Licence 1 Gestion', course: 'Comptabilité générale', room: 'A-201', start: '08:00', end: '10:00', enrolled: 47, present: 39, scans: 40, absent: 4 },
  { id: 'l2-gestion', className: 'Licence 2 Gestion', course: 'Marketing fondamental', room: 'B-104', start: '09:00', end: '11:00', enrolled: 52, present: 44, scans: 44, absent: 5 },
  { id: 'l1-droit', className: 'Licence 1 Droit', course: 'Introduction au droit', room: 'A-105', start: '10:00', end: '12:00', enrolled: 64, present: 58, scans: 58, absent: null },
  { id: 'm1-finance', className: 'Master 1 Finance', course: 'Analyse financière', room: 'C-302', start: '13:00', end: '15:00', enrolled: 35, present: 0, scans: 0, absent: null },
];

const DEMO_ABSENCES = [
  { student: 'Mamadou Diallo', className: 'Licence 1 Gestion', course: 'Comptabilité générale', time: '08:00 – 10:00', status: 'À justifier' },
  { student: 'Aïssatou Bah', className: 'Licence 2 Gestion', course: 'Marketing fondamental', time: '09:00 – 11:00', status: 'Justifiée' },
  { student: 'Ibrahima Camara', className: 'Licence 1 Gestion', course: 'Comptabilité générale', time: '08:00 – 10:00', status: 'À justifier' },
  { student: 'Fatoumata Barry', className: 'Licence 1 Droit', course: 'Introduction au droit', time: '10:00 – 12:00', status: 'En attente' },
];

const DEMO_CLASSES = [
  { name: 'Licence 1 Gestion', level: 'Licence 1', field: 'Gestion', students: 47, courses: 6 },
  { name: 'Licence 2 Gestion', level: 'Licence 2', field: 'Gestion', students: 52, courses: 7 },
  { name: 'Licence 1 Droit', level: 'Licence 1', field: 'Droit', students: 64, courses: 8 },
  { name: 'Master 1 Finance', level: 'Master 1', field: 'Finance', students: 35, courses: 5 },
];

const DEMO_COURSES = [
  { name: 'Comptabilité générale', className: 'Licence 1 Gestion', teacher: 'M. Camara', room: 'A-201', time: 'Lun. · 08:00 – 10:00' },
  { name: 'Marketing fondamental', className: 'Licence 2 Gestion', teacher: 'Mme Bah', room: 'B-104', time: 'Lun. · 09:00 – 11:00' },
  { name: 'Introduction au droit', className: 'Licence 1 Droit', teacher: 'M. Diallo', room: 'A-105', time: 'Lun. · 10:00 – 12:00' },
  { name: 'Analyse financière', className: 'Master 1 Finance', teacher: 'Mme Barry', room: 'C-302', time: 'Lun. · 13:00 – 15:00' },
];

const DEMO_STUDENTS = [
  { id: 'ETU-2026-001', name: 'Mamadou Diallo', className: 'Licence 1 Gestion', status: 'Inscrit' },
  { id: 'ETU-2026-002', name: 'Aïssatou Bah', className: 'Licence 2 Gestion', status: 'Inscrit' },
  { id: 'ETU-2026-003', name: 'Ibrahima Camara', className: 'Licence 1 Gestion', status: 'Dossier à compléter' },
  { id: 'ETU-2026-004', name: 'Fatoumata Barry', className: 'Licence 1 Droit', status: 'Inscrit' },
  { id: 'ETU-2026-005', name: 'Alpha Condé', className: 'Master 1 Finance', status: 'Inscrit' },
  { id: 'ETU-2026-006', name: 'Mariama Sow', className: 'Licence 2 Gestion', status: 'Inscrit' },
];

const DEMO_QR_CARDS = [
  { code: 'QR-26-001', name: 'Mamadou Diallo', className: 'Licence 1 Gestion', status: 'Émise' },
  { code: 'QR-26-002', name: 'Aïssatou Bah', className: 'Licence 2 Gestion', status: 'Émise' },
  { code: 'QR-26-003', name: 'Ibrahima Camara', className: 'Licence 1 Gestion', status: 'À imprimer' },
  { code: 'QR-26-004', name: 'Fatoumata Barry', className: 'Licence 1 Droit', status: 'Émise' },
];

const DEMO_FEES = [
  { name: 'Frais d’inscription', className: 'Toutes les classes', amount: '150 000 GNF', period: 'Annuel' },
  { name: 'Droits de scolarité', className: 'Licence', amount: '1 200 000 GNF', period: 'Annuel' },
  { name: 'Droits de scolarité', className: 'Master', amount: '1 800 000 GNF', period: 'Annuel' },
];

const DEMO_NOTIFICATIONS = [
  { id: 'notification-absence', title: 'Absences à vérifier', body: 'Deux absences restent à justifier.', time: '10:15', category: 'Présences', priority: 'À traiter' },
  { id: 'notification-course', title: 'Cours cet après-midi', body: 'Master 1 Finance à 13:00.', time: '09:40', category: 'Cours', priority: 'Information' },
  { id: 'notification-card', title: 'Carte QR à préparer', body: 'Une carte est encore « À imprimer ».', time: '08:55', category: 'Cartes élèves', priority: 'Information' },
];

const DEMO_ACCOUNT = {
  name: 'Administrateur de démonstration',
  initials: 'AD',
  email: 'direction@univia.demo',
  role: 'Direction',
  school: 'Établissement de démonstration',
};

/** Titre court + sous-titre d’une ligne. Rien d’autre. */
const SECTION_META: Record<SectionId, { title: string; subtitle: string }> = {
  overview: { title: 'Aujourd’hui', subtitle: '' },
  absences: { title: 'Absences', subtitle: 'Justifications du jour' },
  academic: { title: 'Classes & cours', subtitle: '4 classes · 4 cours' },
  'students-qr': { title: 'Élèves', subtitle: 'Dossiers et cartes QR' },
  'school-life': { title: 'Scolarité', subtitle: 'Grilles de frais' },
  accounting: { title: 'Comptabilité', subtitle: 'Journal des règlements' },
  profile: { title: 'Mon compte', subtitle: 'Compte de démonstration' },
  settings: { title: 'Paramètres', subtitle: 'Préférences locales' },
  subscription: { title: 'Abonnement', subtitle: 'Forfait et modules' },
  notifications: { title: 'Notifications', subtitle: 'Centre de notifications' },
  team: { title: 'Équipe', subtitle: 'Membres et accès' },
  reports: { title: 'Rapports', subtitle: 'Exports fictifs' },
  exams: { title: 'Examens', subtitle: 'Évaluations et résultats' },
  scanner: { title: 'Scanner QR', subtitle: 'Simulation, caméra désactivée' },
  'platform-schools': { title: 'Établissements', subtitle: 'Portefeuille plateforme' },
  'platform-accounts': { title: 'Comptes', subtitle: 'Comptes du service' },
  'platform-subscriptions': { title: 'Abonnements', subtitle: 'Offres et statuts' },
  'platform-activity': { title: 'Activité', subtitle: 'Journal d’audit' },
};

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
    account: <><circle cx="12" cy="8" r="3.5" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.5.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.5-.9l-1.7.6-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.8l-1.4-1.1 1.4-2.4 1.7.6a8 8 0 0 1 1.5-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.5.9l1.7-.6 1.4 2.4-1.4 1.1a7 7 0 0 1 0 1.8Z" /></>,
    subscription: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M8 15h5" /></>,
    platform: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4M7 8h4M7 12h10" /></>,
    chevron: <><path d="m9 18 6-6-6-6" /></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M5.5 9a7 7 0 0 1 12-2L20 12M4 12l2.5 5a7 7 0 0 0 12-2" /></>,
    download: <><path d="M12 3v12M7 10l5 5 5-5M4 19v2h16v-2" /></>,
  };

  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {shapes[name]}
    </svg>
  );
}

function formatNumber(value: number) {
  return new Intl.NumberFormat('fr-FR').format(value);
}

function exportCsv(rows: AttendanceRow[]) {
  const header = ['Classe', 'Cours', 'Salle', 'Horaire', 'Présents', 'Absents'];
  const values = rows.map((row) => [row.className, row.course, row.room, `${row.start} – ${row.end}`, row.present, row.absent ?? 'En attente']);
  const escapeCell = (value: string | number) => '"' + String(value).replace(/"/g, '""') + '"';
  const csv = [header, ...values].map((line) => line.map(escapeCell).join(';')).join('\r\n');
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

type Tone = 'present' | 'absent' | 'pending' | 'neutral';

function toneFor(status: string): Tone {
  if (['Justifiée', 'Inscrit', 'Émise', 'Confirmé', 'Actif', 'Disponible', 'Réussi'].includes(status)) return 'present';
  if (['À justifier', 'À valider', 'À imprimer', 'À compléter', 'À vérifier', 'À corriger', 'Dossier à compléter'].includes(status)) return 'absent';
  if (status === 'En attente' || status.startsWith('En grâce') || status.startsWith('Période')) return 'pending';
  return 'neutral';
}

function StatusPill({ children, tone }: { children: ReactNode; tone?: Tone }) {
  const resolved = tone ?? (typeof children === 'string' ? toneFor(children) : 'neutral');
  return <span className={styles.status + ' ' + styles[resolved]}>{children}</span>;
}

function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className={styles.pageHeader}>
      <div>
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {action ? <div className={styles.pageAction}>{action}</div> : null}
    </div>
  );
}

function MetricStrip({ items }: { items: { label: string; value: string; hint: string }[] }) {
  return (
    <div className={styles.metrics}>
      {items.map((item) => (
        <article className={styles.metric} key={item.label}>
          <span>{item.label}</span>
          <strong key={item.value}>{item.value}</strong>
          <small>{item.hint}</small>
        </article>
      ))}
    </div>
  );
}

type ListRowData = {
  key: string;
  primary: ReactNode;
  secondary?: ReactNode;
  trailing?: ReactNode;
};

/** Liste groupée : un panneau blanc, des lignes séparées par un filet. */
function GroupPanel({ title, count, action, rows }: { title: string; count?: number; action?: ReactNode; rows: ListRowData[] }) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h2>{title}</h2>
        {action ?? (count !== undefined ? <span className={styles.panelCount}>{count}</span> : null)}
      </div>
      <ul className={styles.rows}>
        {rows.map((row) => (
          <li key={row.key} className={styles.row}>
            <span className={styles.rowMain}>
              <strong>{row.primary}</strong>
              {row.secondary ? <small>{row.secondary}</small> : null}
            </span>
            {row.trailing ? <span className={styles.rowTrailing}>{row.trailing}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function SegmentedTabs<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className={styles.tabs} role="tablist" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          className={value === option.value ? styles.tabActive : ''}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export default function DirectorDashboardPreview() {
  const [activeSection, setActiveSection] = useState<SectionId>('overview');
  const [activeRole, setActiveRole] = useState<RoleId>('school_admin');
  const [activePlan, setActivePlan] = useState<PlanId>('professional');
  const [selectedDate, setSelectedDate] = useState(DEMO_DATE);
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedCourse, setSelectedCourse] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState('');
  const [scanSimulationCount, setScanSimulationCount] = useState(0);
  const [academicTab, setAcademicTab] = useState<'classes' | 'courses'>('classes');
  const [studentQrTab, setStudentQrTab] = useState<'students' | 'qr'>('students');
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [roleSwitcherOpen, setRoleSwitcherOpen] = useState(false);
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>([]);
  const [demoLanguage, setDemoLanguage] = useState('Français');
  const [demoTimezone, setDemoTimezone] = useState('Africa/Conakry');
  const [demoCurrency, setDemoCurrency] = useState('GNF');
  const [settingsNotice, setSettingsNotice] = useState('');
  const notificationRef = useRef<HTMLDivElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  const classes = useMemo(() => Array.from(new Set(DEMO_ROWS.map((row) => row.className))), []);
  const courses = useMemo(() => Array.from(new Set(DEMO_ROWS.map((row) => row.course))), []);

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
    ? new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(selectedDate + 'T12:00:00'))
    : 'Date non sélectionnée';

  const attendanceRate = totals.enrolled ? Math.round((totals.present / totals.enrolled) * 100) : 0;
  const activeFilterCount = (selectedDate !== DEMO_DATE ? 1 : 0) + (selectedClass ? 1 : 0) + (selectedCourse ? 1 : 0);

  const activeMeta = SECTION_META[activeSection];
  const currentRole = ROLE_PROFILES[activeRole];
  const currentPlan = PLAN_PROFILES[activePlan];
  const planAllows = (section: SectionId) => {
    if (activeRole === 'platform_admin') return true;
    if (['overview', 'profile', 'settings', 'subscription', 'notifications'].includes(section)) return true;
    const moduleBySection: Partial<Record<SectionId, string>> = { academic: 'academic', 'students-qr': 'academic', absences: 'attendance', 'school-life': 'school-life', accounting: 'accounting', team: 'team', reports: 'reports', exams: 'exams', scanner: 'attendance' };
    const requiredModule = moduleBySection[section];
    return !requiredModule || currentPlan.modules.includes(requiredModule);
  };
  const roleSections = ROLE_SECTIONS[activeRole].filter(planAllows);
  const navGroups = ROLE_NAV[activeRole]
    .map((group) => ({ ...group, items: group.items.filter((item) => roleSections.includes(item.section)) }))
    .filter((group) => group.items.length > 0);
  const unreadNotifications = DEMO_NOTIFICATIONS.filter((notification) => !readNotificationIds.includes(notification.id));

  const goTo = (section: SectionId) => {
    setActiveSection(section);
    setNotificationOpen(false);
    setAccountMenuOpen(false);
  };

  const selectDemoRole = (role: RoleId) => {
    setActiveRole(role);
    setActiveSection('overview');
    setAccountMenuOpen(false);
    setRoleSwitcherOpen(false);
    setNotificationOpen(false);
    setRefreshMessage('');
    setScanSimulationCount(0);
  };

  const selectDemoPlan = (plan: PlanId) => {
    setActivePlan(plan);
    const moduleBySection: Partial<Record<SectionId, string>> = { academic: 'academic', 'students-qr': 'academic', absences: 'attendance', 'school-life': 'school-life', accounting: 'accounting', team: 'team', reports: 'reports', exams: 'exams', scanner: 'attendance' };
    const requiredModule = moduleBySection[activeSection];
    if (requiredModule && !PLAN_PROFILES[plan].modules.includes(requiredModule)) setActiveSection('overview');
  };

  const resetFilters = () => {
    setSelectedDate(DEMO_DATE);
    setSelectedClass('');
    setSelectedCourse('');
  };

  const refreshDemo = () => {
    setRefreshMessage(
      'Actualisé à ' +
        new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date()) +
        ' · données fictives',
    );
  };

  useEffect(() => {
    if (!notificationOpen && !accountMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (!notificationRef.current?.contains(event.target)) setNotificationOpen(false);
      if (!accountMenuRef.current?.contains(event.target)) setAccountMenuOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNotificationOpen(false);
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [notificationOpen, accountMenuOpen]);

  const markNotificationRead = (id: string) => {
    setReadNotificationIds((current) => (current.includes(id) ? current : [...current, id]));
  };

  const markAllNotificationsRead = () => {
    setReadNotificationIds(DEMO_NOTIFICATIONS.map((notification) => notification.id));
  };

  const overviewSubtitle =
    activeRole === 'platform_admin'
      ? 'Plateforme UNIVIA · ' + dateLabel
      : currentRole.short + ' · ' + dateLabel;

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <Link className={styles.brand} href="/demo/dashboard-directeur" aria-label="UNIVIA, aujourd’hui" onClick={() => goTo('overview')}>
          <UniviaLogo variant="icon" size={34} />
          <span className={styles.brandText}>
            <strong>UNIVIA</strong>
            <small>{currentRole.school}</small>
          </span>
        </Link>

        <nav className={styles.navigation} aria-label={`Navigation — ${currentRole.label}`}>
          {navGroups.map((group) => (
            <div key={group.title ?? 'principal'} className={styles.navGroup}>
              {group.title ? <p className={styles.navGroupTitle}>{group.title}</p> : null}
              {group.items.map((item) => (
                <button
                  key={item.section}
                  type="button"
                  className={activeSection === item.section ? styles.navActive : styles.navItem}
                  aria-current={activeSection === item.section ? 'page' : undefined}
                  onClick={() => goTo(item.section)}
                >
                  <Icon name={item.icon} className={styles.navIcon} />
                  <span>{item.label}</span>
                  {item.section === 'overview' && unreadNotifications.length > 0 ? (
                    <span className={styles.navBadge} aria-label={unreadNotifications.length + ' notifications non lues'}>
                      {unreadNotifications.length}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className={styles.sidebarFooter}>
          <strong>{activeRole === 'platform_admin' ? 'Multi-établissements' : 'Forfait ' + currentPlan.label}</strong>
          <span>Profil simulé : {currentRole.label}</span>
        </div>
      </aside>

      <div className={styles.workspace}>
        <header className={styles.topbar}>
          <span className={styles.topbarDate}>{dateLabel}</span>
          <div className={styles.topbarRight}>
            <div className={styles.menuWrap} ref={notificationRef}>
              <button
                className={styles.iconButton}
                type="button"
                aria-label={unreadNotifications.length ? `Notifications : ${unreadNotifications.length} non lues` : 'Notifications'}
                aria-expanded={notificationOpen}
                aria-controls="director-demo-notifications"
                onClick={() => { setNotificationOpen((open) => !open); setAccountMenuOpen(false); }}
              >
                <Icon name="bell" />
                {unreadNotifications.length > 0 ? <span className={styles.iconBadge}>{unreadNotifications.length}</span> : null}
              </button>
              {notificationOpen && (
                <section className={styles.menuPanel} id="director-demo-notifications" role="dialog" aria-label="Notifications récentes">
                  <div className={styles.menuHeader}>
                    <h2>Notifications</h2>
                    <button className={styles.textButton} type="button" onClick={markAllNotificationsRead} disabled={!unreadNotifications.length}>
                      Tout lire
                    </button>
                  </div>
                  <ul className={styles.rows}>
                    {DEMO_NOTIFICATIONS.map((notification) => {
                      const isRead = readNotificationIds.includes(notification.id);
                      return (
                        <li key={notification.id} className={styles.row + (isRead ? ' ' + styles.rowRead : '')}>
                          <span className={styles.rowMain}>
                            <strong>
                              {!isRead && <span className={styles.unreadDot} aria-hidden="true" />}
                              {notification.title}
                            </strong>
                            <small>{notification.body}</small>
                            <small>{notification.time} · {notification.category}</small>
                          </span>
                          {!isRead && (
                            <Button size="sm" variant="secondary" onClick={() => markNotificationRead(notification.id)}>
                              Lire
                            </Button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  <button className={styles.menuFooterButton} type="button" onClick={() => goTo('notifications')}>
                    Tout voir
                  </button>
                </section>
              )}
            </div>

            <div className={styles.menuWrap} ref={accountMenuRef}>
              <button
                className={styles.profileButton}
                type="button"
                onClick={() => { setAccountMenuOpen((open) => !open); setRoleSwitcherOpen(false); setNotificationOpen(false); }}
                aria-label="Ouvrir le menu du compte"
                aria-expanded={accountMenuOpen}
                aria-controls="director-demo-account-menu"
              >
                <span className={styles.avatar}>{currentRole.initials}</span>
                <span className={styles.profileText}>
                  <strong>{currentRole.short}</strong>
                  <small>{activeRole === 'platform_admin' ? 'Plateforme' : 'Établissement'}</small>
                </span>
                <Icon name="chevron" className={styles.profileChevron} />
              </button>
              {accountMenuOpen && (
                <section className={styles.menuPanel} id="director-demo-account-menu" role="menu" aria-label="Menu du compte">
                  <div className={styles.menuIdentity}>
                    <span className={styles.avatar}>{currentRole.initials}</span>
                    <span className={styles.rowMain}>
                      <strong>{currentRole.label}</strong>
                      <small>{currentRole.school}</small>
                    </span>
                  </div>
                  <ul className={styles.rows}>
                    <li className={styles.row}>
                      <button
                        className={styles.menuRowButton}
                        type="button"
                        aria-expanded={roleSwitcherOpen}
                        aria-controls="demo-role-switcher"
                        onClick={() => setRoleSwitcherOpen((open) => !open)}
                      >
                        <Icon name="users" className={styles.menuIcon} />
                        <span className={styles.rowMain}>
                          <strong>Changer de profil</strong>
                          <small>Sans mot de passe</small>
                        </span>
                        <span className={styles.rowMeta}>{currentRole.short}</span>
                        <Icon name="chevron" className={styles.rowChevron + (roleSwitcherOpen ? ' ' + styles.rowChevronOpen : '')} />
                      </button>
                    </li>
                  </ul>
                  {roleSwitcherOpen && (
                    <div className={styles.roleSwitcher} id="demo-role-switcher">
                      {Object.entries(ROLE_PROFILES).map(([role, profile]) => (
                        <button
                          key={role}
                          type="button"
                          role="menuitemradio"
                          aria-checked={activeRole === role}
                          className={styles.roleOption + (activeRole === role ? ' ' + styles.roleOptionActive : '')}
                          onClick={() => selectDemoRole(role as RoleId)}
                        >
                          <span className={styles.avatarSmall}>{profile.initials}</span>
                          <span className={styles.rowMain}>
                            <strong>{profile.label}</strong>
                            <small>{profile.description}</small>
                          </span>
                          {activeRole === role ? <Icon name="check" className={styles.roleCheck} /> : null}
                        </button>
                      ))}
                    </div>
                  )}
                  <ul className={styles.rows}>
                    {([
                      { section: 'profile' as SectionId, icon: 'account' as IconName, label: 'Mon compte', hint: 'Profil et rattachement' },
                      { section: 'settings' as SectionId, icon: 'settings' as IconName, label: 'Paramètres', hint: 'Préférences et sécurité' },
                      { section: 'subscription' as SectionId, icon: 'subscription' as IconName, label: 'Abonnement', hint: 'Forfait et modules' },
                    ]).map((item) => (
                      <li key={item.section} className={styles.row}>
                        <button className={styles.menuRowButton} type="button" role="menuitem" onClick={() => goTo(item.section)}>
                          <Icon name={item.icon} className={styles.menuIcon} />
                          <span className={styles.rowMain}>
                            <strong>{item.label}</strong>
                            <small>{item.hint}</small>
                          </span>
                          <Icon name="chevron" className={styles.rowChevron} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </div>
        </header>

        <main className={styles.main}>
          <p className={styles.demoStrip} role="status">
            <span className={styles.demoDot} aria-hidden="true" />
            Démo multi-profils · données fictives · aucun accès réel
          </p>
          {refreshMessage && activeSection !== 'scanner' ? (
            <p className={styles.notice} role="status">{refreshMessage}</p>
          ) : null}

          <div key={activeSection + '-' + activeRole} className={styles.pageEnter}>
            {activeSection === 'overview' ? (
              <>
                <PageHeader
                  title="Aujourd’hui"
                  subtitle={overviewSubtitle}
                  action={
                    activeRole === 'school_admin' ? (
                      <span className={styles.headerActions}>
                        <Button variant="secondary" size="sm" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}>
                          Filtrer{activeFilterCount > 0 ? ' · ' + activeFilterCount : ''}
                        </Button>
                        <Button variant="ghost" size="sm" icon={<Icon name="refresh" className={styles.buttonIcon} />} onClick={refreshDemo}>
                          Actualiser
                        </Button>
                      </span>
                    ) : undefined
                  }
                />

                {(activeRole === 'platform_admin' || activeRole === 'accountant') && (
                  <MetricStrip
                    items={
                      activeRole === 'platform_admin'
                        ? [
                            { label: 'Établissements', value: '24', hint: 'Échantillon fictif' },
                            { label: 'Abonnements actifs', value: '19', hint: 'Démonstration' },
                            { label: 'Comptes plateforme', value: '6', hint: 'Démonstration' },
                            { label: 'Alertes système', value: '3', hint: 'À examiner' },
                          ]
                        : [
                            { label: 'Encaissements du mois', value: '48,5 M GNF', hint: 'Montant fictif' },
                            { label: 'Règlements à valider', value: '12', hint: 'Démonstration' },
                            { label: 'Soldes à suivre', value: '36', hint: 'Dossiers fictifs' },
                            { label: 'Reçus émis', value: '184', hint: 'Démonstration' },
                          ]
                    }
                  />
                )}

                {activeRole === 'school_admin' && filtersOpen && (
                  <section className={styles.panel + ' ' + styles.filterPanel} aria-label="Filtres du registre">
                    <div className={styles.filterGrid}>
                      <label className={styles.field}>
                        <span>Date</span>
                        <input type="date" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} />
                      </label>
                      <label className={styles.field}>
                        <span>Classe</span>
                        <select value={selectedClass} onChange={(event) => setSelectedClass(event.target.value)}>
                          <option value="">Toutes les classes</option>
                          {classes.map((className) => (
                            <option key={className} value={className}>{className}</option>
                          ))}
                        </select>
                      </label>
                      <label className={styles.field}>
                        <span>Cours</span>
                        <select value={selectedCourse} onChange={(event) => setSelectedCourse(event.target.value)}>
                          <option value="">Tous les cours</option>
                          {courses.map((course) => (
                            <option key={course} value={course}>{course}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    {activeFilterCount > 0 && (
                      <button className={styles.textButton} type="button" onClick={resetFilters}>
                        Réinitialiser les filtres
                      </button>
                    )}
                  </section>
                )}

                {activeRole === 'school_admin' && (
                  <>
                    <MetricStrip
                      items={[
                        { label: 'Effectif', value: formatNumber(totals.enrolled), hint: 'élèves inscrits' },
                        { label: 'Présents', value: formatNumber(totals.present), hint: attendanceRate + ' % de l’effectif' },
                        { label: 'Scans', value: formatNumber(totals.scans), hint: 'aujourd’hui' },
                        { label: 'Cours prévus', value: formatNumber(totals.courses), hint: 'ce jour' },
                      ]}
                    />
                    <section className={styles.panel}>
                      <div className={styles.panelHeader}>
                        <h2>Registre de présence</h2>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={<Icon name="download" className={styles.buttonIcon} />}
                          onClick={() => exportCsv(rows)}
                          disabled={rows.length === 0}
                        >
                          Exporter CSV
                        </Button>
                      </div>
                      {rows.length > 0 ? (
                        <ul className={styles.rows}>
                          {rows.map((row) => (
                            <li key={row.id} className={styles.row}>
                              <span className={styles.rowMain}>
                                <strong>{row.className}</strong>
                                <small>{row.course} · {row.room} · {row.start} – {row.end}</small>
                              </span>
                              <span className={styles.rowTrailing}>
                                <StatusPill tone="present">Présent ({formatNumber(row.present)})</StatusPill>
                                {row.absent === null ? (
                                  <StatusPill tone="pending">En attente</StatusPill>
                                ) : (
                                  <StatusPill tone="absent">Absent ({formatNumber(row.absent)})</StatusPill>
                                )}
                                <ActionMenu
                                  label={'Plus d’actions pour ' + row.className}
                                  items={[{ label: 'Exporter ce cours (CSV)', onSelect: () => exportCsv([row]) }]}
                                />
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <EmptyState
                          title="Aucun cours pour cette sélection"
                          description="Essayez une autre date, classe ou cours."
                          action={
                            <Button variant="secondary" size="sm" onClick={resetFilters}>
                              Réinitialiser les filtres
                            </Button>
                          }
                        />
                      )}
                    </section>
                  </>
                )}

                {activeRole === 'registrar' && (
                  <>
                    <MetricStrip
                      items={[
                        { label: 'Dossiers étudiants', value: '198', hint: 'Échantillon fictif' },
                        { label: 'Inscriptions à finaliser', value: '14', hint: 'À examiner' },
                        { label: 'Groupes pédagogiques', value: '12', hint: 'Organisation démo' },
                        { label: 'Évaluations en cours', value: '6', hint: 'Période fictive' },
                      ]}
                    />
                    <GroupPanel
                      title="Dossiers à traiter"
                      rows={[
                        { key: 'ETU-DEMO-031', primary: 'ETU-DEMO-031', secondary: 'Licence 1 Gestion · Inscription administrative', trailing: <StatusPill>À compléter</StatusPill> },
                        { key: 'ETU-DEMO-044', primary: 'ETU-DEMO-044', secondary: 'Licence 2 Droit · Inscription pédagogique', trailing: <StatusPill>À vérifier</StatusPill> },
                        { key: 'ETU-DEMO-052', primary: 'ETU-DEMO-052', secondary: 'Master 1 Finance · Pièces du dossier', trailing: <StatusPill>En attente</StatusPill> },
                      ]}
                    />
                  </>
                )}

                {activeRole === 'attendance_agent' && (
                  <>
                    <MetricStrip
                      items={[
                        { label: 'Scans du jour', value: '86', hint: 'Simulation' },
                        { label: 'Pointages confirmés', value: '82', hint: 'Réponse serveur fictive' },
                        { label: 'En attente', value: '4', hint: 'File locale fictive' },
                        { label: 'Séance active', value: '1', hint: 'Contexte de démonstration' },
                      ]}
                    />
                    <GroupPanel
                      title="Derniers pointages"
                      rows={[
                        { key: 'p1', primary: 'Mamadou Diallo', secondary: 'Comptabilité générale · 08:12', trailing: <StatusPill>Confirmé</StatusPill> },
                        { key: 'p2', primary: 'Aïssatou Bah', secondary: 'Comptabilité générale · 08:14', trailing: <StatusPill>Confirmé</StatusPill> },
                        { key: 'p3', primary: 'Ibrahima Camara', secondary: 'Comptabilité générale · 08:18', trailing: <StatusPill>En attente</StatusPill> },
                      ]}
                    />
                  </>
                )}

                {activeRole === 'platform_admin' && (
                  <GroupPanel
                    title="Établissements supervisés"
                    rows={[
                      { key: 'univ-demo', primary: 'Université de démonstration', secondary: 'Établissement+ · 42 comptes', trailing: <StatusPill>Actif</StatusPill> },
                      { key: 'alpha', primary: 'Institut supérieur Alpha', secondary: 'Professionnel · 18 comptes', trailing: <StatusPill>Actif</StatusPill> },
                      { key: 'beta', primary: 'Campus Beta', secondary: 'Essentiel · 7 comptes', trailing: <StatusPill>Période de grâce</StatusPill> },
                    ]}
                  />
                )}

                {activeRole === 'accountant' && (
                  <GroupPanel
                    title="Règlements à traiter"
                    rows={[
                      { key: 'PAY-DEMO-041', primary: 'PAY-DEMO-041', secondary: 'Dossier étudiant 041 · 850 000 GNF', trailing: <StatusPill>À valider</StatusPill> },
                      { key: 'PAY-DEMO-042', primary: 'PAY-DEMO-042', secondary: 'Dossier étudiant 042 · 400 000 GNF', trailing: <StatusPill>À valider</StatusPill> },
                      { key: 'PAY-DEMO-043', primary: 'PAY-DEMO-043', secondary: 'Dossier étudiant 043 · 1 200 000 GNF', trailing: <StatusPill>Confirmé</StatusPill> },
                    ]}
                  />
                )}

                <DashboardInsights key={activeRole} role={activeRole} />
              </>
            ) : (
              <>
                <PageHeader
                  title={activeSection === 'school-life' && activeRole === 'accountant' ? 'Frais' : activeMeta.title}
                  subtitle={
                    activeSection === 'absences'
                      ? dateLabel
                      : activeSection === 'notifications'
                        ? unreadNotifications.length + ' non lues'
                        : activeSection === 'subscription'
                          ? 'Forfait ' + currentPlan.label + ' · fictif'
                          : activeMeta.subtitle
                  }
                />

                <DashboardSectionCharts key={activeRole + '-' + activeSection} role={activeRole} section={activeSection} />

                {activeSection === 'absences' && (
                  <>
                    <MetricStrip
                      items={[
                        { label: 'Absences listées', value: String(DEMO_ABSENCES.length), hint: 'Sur les cours affichés' },
                        { label: 'À justifier', value: '2', hint: 'Dossiers à examiner' },
                        { label: 'Justifiées', value: '1', hint: 'Statut enregistré' },
                      ]}
                    />
                    <GroupPanel
                      title="Suivi des absences"
                      count={DEMO_ABSENCES.length}
                      rows={DEMO_ABSENCES.map((item) => ({
                        key: item.student,
                        primary: item.student,
                        secondary: item.className + ' · ' + item.course + ' · ' + item.time,
                        trailing: <StatusPill>{item.status}</StatusPill>,
                      }))}
                    />
                  </>
                )}

                {activeSection === 'academic' && (
                  <>
                    <SegmentedTabs
                      label="Gestion académique"
                      value={academicTab}
                      options={[
                        { value: 'classes', label: 'Classes' },
                        { value: 'courses', label: 'Cours' },
                      ]}
                      onChange={setAcademicTab}
                    />
                    {academicTab === 'classes' ? (
                      <GroupPanel
                        title="Classes"
                        count={DEMO_CLASSES.length}
                        rows={DEMO_CLASSES.map((item) => ({
                          key: item.name,
                          primary: item.name,
                          secondary: item.level + ' · ' + item.field + ' · ' + item.courses + ' cours',
                          trailing: <span className={styles.rowValue}>{formatNumber(item.students)} élèves</span>,
                        }))}
                      />
                    ) : (
                      <GroupPanel
                        title="Cours"
                        count={DEMO_COURSES.length}
                        rows={DEMO_COURSES.map((item) => ({
                          key: item.name,
                          primary: item.name,
                          secondary: item.className + ' · ' + item.teacher + ' · ' + item.room,
                          trailing: <span className={styles.rowValue}>{item.time}</span>,
                        }))}
                      />
                    )}
                  </>
                )}

                {activeSection === 'students-qr' && (
                  <>
                    <SegmentedTabs
                      label="Élèves et cartes QR"
                      value={studentQrTab}
                      options={[
                        { value: 'students', label: 'Élèves' },
                        { value: 'qr', label: 'Cartes QR' },
                      ]}
                      onChange={setStudentQrTab}
                    />
                    {studentQrTab === 'students' ? (
                      <>
                        <MetricStrip
                          items={[
                            { label: 'Élèves listés', value: String(DEMO_STUDENTS.length), hint: 'Échantillon fictif' },
                            { label: 'Classes', value: String(DEMO_CLASSES.length), hint: 'Dans cette maquette' },
                            { label: 'Dossiers à compléter', value: '1', hint: 'Exemple de statut' },
                          ]}
                        />
                        <GroupPanel
                          title="Dossiers élèves"
                          count={DEMO_STUDENTS.length}
                          rows={DEMO_STUDENTS.map((item) => ({
                            key: item.id,
                            primary: item.name,
                            secondary: item.id + ' · ' + item.className,
                            trailing: <StatusPill>{item.status}</StatusPill>,
                          }))}
                        />
                      </>
                    ) : (
                      <>
                        <MetricStrip
                          items={[
                            { label: 'Cartes listées', value: String(DEMO_QR_CARDS.length), hint: 'Échantillon fictif' },
                            { label: 'Émises', value: '3', hint: 'Statut de démonstration' },
                            { label: 'À imprimer', value: '1', hint: 'Statut de démonstration' },
                          ]}
                        />
                        <GroupPanel
                          title="Cartes élèves"
                          count={DEMO_QR_CARDS.length}
                          rows={DEMO_QR_CARDS.map((item) => ({
                            key: item.code,
                            primary: item.name,
                            secondary: item.code + ' · ' + item.className,
                            trailing: <StatusPill>{item.status}</StatusPill>,
                          }))}
                        />
                      </>
                    )}
                  </>
                )}

                {activeSection === 'school-life' && (
                  <GroupPanel
                    title="Grilles de frais"
                    count={DEMO_FEES.length}
                    rows={DEMO_FEES.map((item) => ({
                      key: item.name + '-' + item.className,
                      primary: item.name,
                      secondary: item.className + ' · ' + item.period,
                      trailing: <span className={styles.rowValue}>{item.amount}</span>,
                    }))}
                  />
                )}

                {activeSection === 'accounting' &&
                  (activeRole === 'accountant' ? (
                    <GroupPanel
                      title="Journal des règlements"
                      rows={[
                        { key: 'PAY-DEMO-041', primary: 'PAY-DEMO-041', secondary: 'Dossier 041 · Virement', trailing: <span className={styles.rowTrailing}><span className={styles.rowValue}>850 000 GNF</span><StatusPill>À valider</StatusPill></span> },
                        { key: 'PAY-DEMO-042', primary: 'PAY-DEMO-042', secondary: 'Dossier 042 · Espèces', trailing: <span className={styles.rowTrailing}><span className={styles.rowValue}>400 000 GNF</span><StatusPill>À valider</StatusPill></span> },
                        { key: 'PAY-DEMO-043', primary: 'PAY-DEMO-043', secondary: 'Dossier 043 · Mobile money', trailing: <span className={styles.rowTrailing}><span className={styles.rowValue}>1 200 000 GNF</span><StatusPill>Confirmé</StatusPill></span> },
                      ]}
                    />
                  ) : (
                    <section className={styles.panel}>
                      <EmptyState
                        icon={<Icon name="wallet" className={styles.emptyIcon} />}
                        title="Détail réservé à la Comptabilité"
                        description="Ni paiements individuels, ni reçus ici. Les grilles de frais sont dans Scolarité."
                        action={
                          <Button variant="secondary" size="sm" onClick={() => goTo('school-life')}>
                            Voir les grilles de frais
                          </Button>
                        }
                      />
                    </section>
                  ))}

                {activeSection === 'profile' && (
                  <>
                    <section className={styles.panel}>
                      <div className={styles.identity}>
                        <span className={styles.avatarLarge}>{currentRole.initials}</span>
                        <span className={styles.rowMain}>
                          <strong>{activeRole === 'platform_admin' ? 'Super Admin de démonstration' : currentRole.label}</strong>
                          <small>{currentRole.description}</small>
                        </span>
                      </div>
                      <ul className={styles.rows}>
                        <li className={styles.row}>
                          <span className={styles.rowLabel}>Adresse e-mail</span>
                          <span className={styles.rowValue}>{DEMO_ACCOUNT.email}</span>
                        </li>
                        <li className={styles.row}>
                          <span className={styles.rowLabel}>Rôle actif</span>
                          <span className={styles.rowValue}>{currentRole.label}</span>
                        </li>
                        <li className={styles.row}>
                          <span className={styles.rowLabel}>Contexte</span>
                          <span className={styles.rowValue}>{currentRole.school}</span>
                        </li>
                      </ul>
                    </section>
                    <p className={styles.footnote}>Profil fictif — aucun utilisateur réel.</p>
                  </>
                )}

                {activeSection === 'settings' && (
                  <>
                    <section className={styles.panel}>
                      <div className={styles.panelHeader}>
                        <h2>Préférences</h2>
                      </div>
                      <ul className={styles.rows}>
                        <li className={styles.row}>
                          <label className={styles.settingRow}>
                            <span>Langue de l’interface</span>
                            <select value={demoLanguage} onChange={(event) => { setDemoLanguage(event.target.value); setSettingsNotice(''); }}>
                              <option>Français</option>
                              <option>English</option>
                            </select>
                          </label>
                        </li>
                        <li className={styles.row}>
                          <label className={styles.settingRow}>
                            <span>Fuseau horaire</span>
                            <select value={demoTimezone} onChange={(event) => { setDemoTimezone(event.target.value); setSettingsNotice(''); }}>
                              <option value="Africa/Conakry">Africa/Conakry</option>
                              <option value="UTC">UTC</option>
                              <option value="Europe/Paris">Europe/Paris</option>
                            </select>
                          </label>
                        </li>
                        <li className={styles.row}>
                          <label className={styles.settingRow}>
                            <span>Devise d’affichage</span>
                            <select value={demoCurrency} onChange={(event) => { setDemoCurrency(event.target.value); setSettingsNotice(''); }}>
                              <option value="GNF">GNF — Franc guinéen</option>
                              <option value="EUR">EUR — Euro</option>
                              <option value="USD">USD — Dollar américain</option>
                            </select>
                          </label>
                        </li>
                      </ul>
                      <div className={styles.panelFooter}>
                        <Button size="sm" onClick={() => setSettingsNotice('Préférences enregistrées (démo).')}>
                          Enregistrer
                        </Button>
                        {settingsNotice && (
                          <p className={styles.inlineNotice} role="status">{settingsNotice}</p>
                        )}
                      </div>
                    </section>
                    <section className={styles.panel}>
                      <div className={styles.panelHeader}>
                        <h2>Sécurité du compte</h2>
                        <StatusPill tone="pending">Consultation seulement</StatusPill>
                      </div>
                      <p className={styles.panelText}>Mot de passe et sécurité restent dans l’espace sécurisé du compte.</p>
                    </section>
                  </>
                )}

                {activeSection === 'subscription' && (
                  <>
                    <section className={styles.panel}>
                      <div className={styles.panelHeader}>
                        <h2>Forfait {currentPlan.label}</h2>
                        <StatusPill tone="present">Actif · fictif</StatusPill>
                      </div>
                      <p className={styles.panelText}>{currentPlan.description} Changements locaux à la maquette.</p>
                      <ul className={styles.rows}>
                        <li className={styles.row}>
                          <span className={styles.rowLabel}>Cycle de facturation</span>
                          <span className={styles.rowValue}>Annuel · exemple</span>
                        </li>
                        <li className={styles.row}>
                          <span className={styles.rowLabel}>Modules inclus</span>
                          <span className={styles.rowValue}>{currentPlan.modules.map((module) => MODULE_LABELS[module] ?? module).join(', ')}</span>
                        </li>
                        <li className={styles.row}>
                          <span className={styles.rowLabel}>Prochaine échéance</span>
                          <span className={styles.rowValue}>Non renseignée</span>
                        </li>
                      </ul>
                    </section>
                    <section className={styles.panel} aria-label="Changer le forfait de démonstration">
                      <div className={styles.panelHeader}>
                        <h2>Simuler un autre forfait</h2>
                      </div>
                      <p className={styles.panelText}>Le forfait filtre les modules, sans changer les permissions du rôle.</p>
                      <div className={styles.planGrid}>
                        {Object.entries(PLAN_PROFILES).map(([plan, profile]) => (
                          <button
                            key={plan}
                            type="button"
                            aria-pressed={activePlan === plan}
                            className={styles.planCard + (activePlan === plan ? ' ' + styles.planCardActive : '')}
                            onClick={() => selectDemoPlan(plan as PlanId)}
                          >
                            <span className={styles.planCardTop}>
                              <strong>{profile.label}</strong>
                              {activePlan === plan ? <Icon name="check" className={styles.roleCheck} /> : null}
                            </span>
                            <small>{profile.modules.length} modules</small>
                          </button>
                        ))}
                      </div>
                    </section>
                    <MetricStrip
                      items={[
                        { label: 'Utilisateurs', value: '8 / ' + currentPlan.quotas.users, hint: 'Quota fictif' },
                        { label: 'Élèves', value: '198 / ' + currentPlan.quotas.students, hint: 'Quota fictif' },
                        { label: 'Stockage', value: '1,2 / ' + currentPlan.quotas.storage, hint: 'Quota fictif' },
                      ]}
                    />
                  </>
                )}

                {activeSection === 'team' && (
                  <GroupPanel
                    title="Membres"
                    count={4}
                    rows={[
                      { key: 'aminata', primary: 'Aminata Diallo', secondary: 'Responsable scolarité · Dossiers & inscriptions', trailing: <StatusPill>Actif</StatusPill> },
                      { key: 'mamadou', primary: 'Mamadou Camara', secondary: 'Comptable · Finance', trailing: <StatusPill>Actif</StatusPill> },
                      { key: 'fatou', primary: 'Fatou Bah', secondary: 'Agent de pointage · Scanner QR', trailing: <StatusPill>Actif</StatusPill> },
                      { key: 'ibrahima', primary: 'Ibrahima Barry', secondary: 'Enseignant · Cours affectés', trailing: <StatusPill>Actif</StatusPill> },
                    ]}
                  />
                )}

                {activeSection === 'reports' && (
                  <>
                    <MetricStrip
                      items={[
                        { label: 'Présence moyenne', value: '87 %', hint: 'Fictif' },
                        { label: 'Inscriptions', value: '198', hint: 'Fictif' },
                        { label: 'Cours réalisés', value: '42', hint: 'Fictif' },
                        { label: 'Alertes', value: '8', hint: 'Fictif' },
                      ]}
                    />
                    <GroupPanel
                      title="Rapports disponibles"
                      rows={[
                        { key: 'presences', primary: 'Synthèse des présences', secondary: 'Décembre 2026 · CSV', trailing: <StatusPill>Disponible</StatusPill> },
                        { key: 'inscriptions', primary: 'État des inscriptions', secondary: 'Année 2026–2027 · PDF', trailing: <StatusPill>Aperçu uniquement</StatusPill> },
                        { key: 'activite', primary: 'Activité académique', secondary: 'Semestre 1 · PDF', trailing: <StatusPill>Aperçu uniquement</StatusPill> },
                      ]}
                    />
                  </>
                )}

                {activeSection === 'exams' && (
                  <GroupPanel
                    title="Évaluations"
                    rows={[
                      { key: 'ue101', primary: 'Contrôle continu — UE 101', secondary: 'Licence 1 Gestion · Semestre 1', trailing: <StatusPill>Notes en saisie</StatusPill> },
                      { key: 'ue204', primary: 'Examen — UE 204', secondary: 'Licence 2 Gestion · Semestre 1', trailing: <StatusPill>À corriger</StatusPill> },
                      { key: 'delib', primary: 'Délibération — L1 Droit', secondary: 'Licence 1 Droit · Semestre 1', trailing: <StatusPill>Non publiée</StatusPill> },
                    ]}
                  />
                )}

                {activeSection === 'scanner' && (
                  <section className={styles.scannerPanel}>
                    <div className={styles.scannerFrame + (scanSimulationCount > 0 ? ' ' + styles.scannerFrameResult : '')}>
                      {scanSimulationCount > 0 && <span key={scanSimulationCount} className={styles.scannerSweep} aria-hidden="true" />}
                      <Icon key={scanSimulationCount} name="scan" className={styles.scannerIcon} />
                      <strong>Zone de lecture QR</strong>
                      <span>Caméra désactivée</span>
                    </div>
                    <div className={styles.scannerSide}>
                      <h2>Pointage de démonstration</h2>
                      <label className={styles.field}>
                        <span>Séance</span>
                        <select defaultValue="Comptabilité générale — L1 Gestion">
                          <option>Comptabilité générale — L1 Gestion</option>
                          <option>Marketing fondamental — L2 Gestion</option>
                        </select>
                      </label>
                      <Button
                        onClick={() => {
                          setScanSimulationCount((count) => count + 1);
                          setRefreshMessage('Scan simulé — aucun pointage enregistré.');
                        }}
                      >
                        Simuler un scan QR
                      </Button>
                      {refreshMessage.startsWith('Scan simulé') && (
                        <p key={refreshMessage + scanSimulationCount} className={styles.inlineNotice} role="status">
                          {refreshMessage}
                        </p>
                      )}
                    </div>
                  </section>
                )}

                {activeSection === 'platform-schools' && (
                  <GroupPanel
                    title="Portefeuille"
                    rows={[
                      { key: 'univ-demo', primary: 'Université de démonstration', secondary: 'univ-demo · Établissement+', trailing: <StatusPill>Actif</StatusPill> },
                      { key: 'alpha', primary: 'Institut supérieur Alpha', secondary: 'alpha · Professionnel', trailing: <StatusPill>Actif</StatusPill> },
                      { key: 'beta', primary: 'Campus Beta', secondary: 'beta · Essentiel', trailing: <StatusPill>En grâce</StatusPill> },
                    ]}
                  />
                )}

                {activeSection === 'platform-accounts' && (
                  <GroupPanel
                    title="Comptes plateforme"
                    rows={[
                      { key: 'admin', primary: 'admin@univia.demo', secondary: 'Super Admin · Aujourd’hui', trailing: <StatusPill>Actif</StatusPill> },
                      { key: 'support', primary: 'support@univia.demo', secondary: 'Support autorisé · Hier', trailing: <StatusPill>Actif</StatusPill> },
                    ]}
                  />
                )}

                {activeSection === 'platform-subscriptions' && (
                  <GroupPanel
                    title="Abonnements SaaS"
                    rows={[
                      { key: 'univ-demo', primary: 'Université de démonstration', secondary: 'Établissement+ · Annuel', trailing: <StatusPill>Actif</StatusPill> },
                      { key: 'alpha', primary: 'Institut supérieur Alpha', secondary: 'Professionnel · Mensuel', trailing: <StatusPill>Actif</StatusPill> },
                      { key: 'beta', primary: 'Campus Beta', secondary: 'Essentiel · Mensuel', trailing: <StatusPill>En grâce</StatusPill> },
                    ]}
                  />
                )}

                {activeSection === 'platform-activity' && (
                  <GroupPanel
                    title="Journal d’activité"
                    rows={[
                      { key: 'creation', primary: 'Création établissement', secondary: 'Super Admin · 08/12/2026', trailing: <StatusPill>Réussi</StatusPill> },
                      { key: 'forfait', primary: 'Changement de forfait', secondary: 'Super Admin · 07/12/2026', trailing: <StatusPill>Réussi</StatusPill> },
                      { key: 'invitation', primary: 'Invitation support', secondary: 'Super Admin · 06/12/2026', trailing: <StatusPill>En attente</StatusPill> },
                    ]}
                  />
                )}

                {activeSection === 'notifications' && (
                  <section className={styles.panel}>
                    <div className={styles.panelHeader}>
                      <h2>Centre de notifications</h2>
                      <button className={styles.textButton} type="button" onClick={markAllNotificationsRead} disabled={!unreadNotifications.length}>
                        Tout lire
                      </button>
                    </div>
                    <ul className={styles.rows}>
                      {DEMO_NOTIFICATIONS.map((notification) => {
                        const isRead = readNotificationIds.includes(notification.id);
                        return (
                          <li key={notification.id} className={styles.row + (isRead ? ' ' + styles.rowRead : '')}>
                            <span className={styles.rowMain}>
                              <strong>
                                {!isRead && <span className={styles.unreadDot} aria-hidden="true" />}
                                {notification.title}
                              </strong>
                              <small>{notification.body}</small>
                              <small>{notification.time} · {notification.category} · {notification.priority}</small>
                            </span>
                            {isRead ? (
                              <StatusPill tone="neutral">Lue</StatusPill>
                            ) : (
                              <Button size="sm" variant="secondary" onClick={() => markNotificationRead(notification.id)}>
                                Marquer comme lue
                              </Button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
