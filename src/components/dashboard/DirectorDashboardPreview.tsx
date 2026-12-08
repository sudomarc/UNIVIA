'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import styles from './DirectorDashboardPreview.module.css';
import { DashboardInsights } from './DashboardInsights';
import { DashboardSectionCharts } from './DashboardSectionCharts';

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
  platform_admin: { label: 'Super Admin plateforme', short: 'Super Admin', initials: 'SA', description: 'Pilotage du service SaaS, établissements, accès et abonnements.', school: 'Plateforme UNIVIA' },
  school_admin: { label: "Administrateur d’établissement", short: 'Administration', initials: 'AD', description: 'Pilotage institutionnel, équipe, configuration et supervision.', school: 'Université de démonstration' },
  registrar: { label: 'Responsable scolarité', short: 'Scolarité', initials: 'SC', description: 'Dossiers étudiants, inscriptions et organisation académique.', school: 'Université de démonstration' },
  accountant: { label: 'Comptable / responsable financier', short: 'Comptabilité', initials: 'CO', description: 'Frais, règlements, reçus et suivi financier.', school: 'Université de démonstration' },
  attendance_agent: { label: 'Agent de pointage', short: 'Pointage', initials: 'AP', description: 'Pointage QR des séances autorisées et suivi des synchronisations.', school: 'Université de démonstration' },
};

const PLAN_PROFILES: Record<PlanId, { label: string; description: string; modules: string[]; quotas: { users: string; students: string; storage: string } }> = {
  essential: { label: 'Essentiel', description: 'Socle de gestion et présence.', modules: ['academic', 'attendance', 'school-life'], quotas: { users: '5', students: '500', storage: '2 Go' } },
  professional: { label: 'Professionnel', description: 'Gestion académique étendue et pilotage.', modules: ['academic', 'attendance', 'school-life', 'team', 'accounting', 'exams', 'reports'], quotas: { users: '25', students: '2 500', storage: '20 Go' } },
  enterprise: { label: 'Établissement+', description: 'Tous les modules établissement disponibles dans cette maquette.', modules: ['academic', 'attendance', 'school-life', 'team', 'accounting', 'exams', 'reports'], quotas: { users: 'Illimité', students: 'Illimité', storage: '100 Go' } },
};

const ROLE_SECTIONS: Record<RoleId, SectionId[]> = {
  platform_admin: ['overview', 'platform-schools', 'platform-accounts', 'platform-subscriptions', 'platform-activity'],
  school_admin: ['overview', 'absences', 'academic', 'students-qr', 'school-life', 'team', 'reports'],
  registrar: ['overview', 'absences', 'academic', 'students-qr', 'school-life', 'exams', 'reports'],
  accountant: ['overview', 'school-life', 'accounting', 'reports'],
  attendance_agent: ['overview', 'absences', 'scanner'],
};

const ROLE_NAV: Record<RoleId, { label: string; section: SectionId; icon: IconName }[]> = {
  platform_admin: [
    { label: 'Vue plateforme', section: 'overview', icon: 'home' },
    { label: 'Établissements', section: 'platform-schools', icon: 'platform' },
    { label: 'Comptes plateforme', section: 'platform-accounts', icon: 'users' },
    { label: 'Plans & abonnements', section: 'platform-subscriptions', icon: 'subscription' },
    { label: 'Activité & audit', section: 'platform-activity', icon: 'check' },
  ],
  school_admin: [
    { label: 'Vue générale', section: 'overview', icon: 'home' },
    { label: 'Absences', section: 'absences', icon: 'absence' },
    { label: 'Classes & cours', section: 'academic', icon: 'academic' },
    { label: 'Élèves & cartes QR', section: 'students-qr', icon: 'students' },
    { label: 'Scolarité', section: 'school-life', icon: 'school' },
    { label: 'Équipe & comptes', section: 'team', icon: 'users' },
    { label: 'Rapports', section: 'reports', icon: 'check' },
  ],
  registrar: [
    { label: 'Vue générale', section: 'overview', icon: 'home' },
    { label: 'Dossiers & élèves', section: 'students-qr', icon: 'students' },
    { label: 'Organisation académique', section: 'academic', icon: 'academic' },
    { label: 'Inscriptions & scolarité', section: 'school-life', icon: 'school' },
    { label: 'Absences', section: 'absences', icon: 'absence' },
    { label: 'Examens & résultats', section: 'exams', icon: 'calendar' },
    { label: 'Rapports', section: 'reports', icon: 'check' },
  ],
  accountant: [
    { label: 'Vue financière', section: 'overview', icon: 'home' },
    { label: 'Frais & barèmes', section: 'school-life', icon: 'school' },
    { label: 'Comptabilité', section: 'accounting', icon: 'wallet' },
    { label: 'Rapports financiers', section: 'reports', icon: 'check' },
  ],
  attendance_agent: [
    { label: 'Accueil pointage', section: 'overview', icon: 'home' },
    { label: 'Scanner QR', section: 'scanner', icon: 'scan' },
    { label: 'Historique & absences', section: 'absences', icon: 'absence' },
  ],
};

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
  {
    id: 'notification-absence',
    title: 'Absences à vérifier',
    body: 'Deux absences de la journée restent à justifier dans le registre de démonstration.',
    time: '10:15',
    category: 'Présences',
    priority: 'À traiter',
  },
  {
    id: 'notification-course',
    title: 'Cours prévu cet après-midi',
    body: 'Le cours de Master 1 Finance figure au planning de démonstration à 13:00.',
    time: '09:40',
    category: 'Cours',
    priority: 'Information',
  },
  {
    id: 'notification-card',
    title: 'Carte QR à préparer',
    body: 'Une carte élève est encore indiquée « À imprimer » dans cet échantillon.',
    time: '08:55',
    category: 'Cartes élèves',
    priority: 'Information',
  },
];

const DEMO_ACCOUNT = {
  name: 'Administrateur de démonstration',
  initials: 'AD',
  email: 'direction@univia.demo',
  role: 'Direction',
  school: 'Établissement de démonstration',
};

const SECTION_META: Record<SectionId, { title: string; description: string }> = {
  overview: { title: 'Vue générale', description: 'Suivi des présences en temps réel.' },
  absences: { title: 'Absences', description: 'Consultez les absences déclarées et leur état de justification.' },
  academic: { title: 'Classes & cours', description: 'Consultez les classes, les effectifs et les cours organisés.' },
  'students-qr': { title: 'Élèves & cartes QR', description: 'Consultez les dossiers élèves et la préparation de leurs cartes QR.' },
  'school-life': { title: 'Scolarité', description: 'Consultez les grilles de frais scolaires de démonstration.' },
  accounting: { title: 'Comptabilité', description: 'Accès aux informations comptables selon les permissions du rôle.' },
  profile: { title: 'Mon compte', description: 'Informations du compte de démonstration et de son rattachement.' },
  settings: { title: 'Paramètres', description: 'Préférences de l’établissement et sécurité du compte.' },
  subscription: { title: 'Abonnement', description: 'Forfait, droits et consommation présentés à titre de démonstration.' },
  notifications: { title: 'Notifications', description: 'Centre de notifications de démonstration.' },
  team: { title: 'Équipe & comptes', description: 'Membres, rôles et accès de démonstration.' },
  reports: { title: 'Rapports & pilotage', description: 'Indicateurs et exports synthétiques selon le profil.' },
  exams: { title: 'Examens & résultats', description: 'Évaluations et validations académiques — aperçu de démonstration.' },
  scanner: { title: 'Scanner QR', description: 'Espace de pointage de l’agent — simulation sans caméra ni écriture réelle.' },
  'platform-schools': { title: 'Établissements', description: 'Gestion du portefeuille d’établissements de la plateforme.' },
  'platform-accounts': { title: 'Comptes plateforme', description: 'Comptes et accès d’administration de la plateforme.' },
  'platform-subscriptions': { title: 'Plans & abonnements', description: 'Offres SaaS et consommation des établissements.' },
  'platform-activity': { title: 'Activité & audit', description: 'Événements de plateforme et traçabilité de démonstration.' },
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

function ContentTable({
  title,
  description,
  headers,
  rows,
}: {
  title: string;
  description: string;
  headers: string[];
  rows: ReactNode[][];
}) {
  return (
    <section className={styles.registerPanel}>
      <div className={styles.panelHeader}>
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
      </div>
      <div className={styles.tableScroll}>
        <table className={styles.registerTable}>
          <thead>
            <tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                {row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function MetricStrip({ items }: { items: { label: string; value: string; hint: string }[] }) {
  return (
    <div className={styles.sectionMetrics}>
      {items.map((item) => (
        <article className={styles.sectionMetric} key={item.label}>
          <span>{item.label}</span>
          <strong key={item.value}>{item.value}</strong>
          <small>{item.hint}</small>
        </article>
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

  const refreshDemo = () => {
    setRefreshMessage(
      'Données de démonstration actualisées à ' +
        new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date()),
    );
  };

  const attendanceRate = totals.enrolled
    ? Math.round((totals.present / totals.enrolled) * 100)
    : 0;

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
  const roleNavItems = ROLE_NAV[activeRole].filter((item) => roleSections.includes(item.section));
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
  const unreadNotifications = DEMO_NOTIFICATIONS.filter(
    (notification) => !readNotificationIds.includes(notification.id),
  );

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
    setReadNotificationIds((current) => current.includes(id) ? current : [...current, id]);
  };

  const markAllNotificationsRead = () => {
    setReadNotificationIds(DEMO_NOTIFICATIONS.map((notification) => notification.id));
  };

  const openAllNotifications = () => {
    setActiveSection('notifications');
    setNotificationOpen(false);
  };

  return (
    <div className={styles.app}>
      <aside className={styles.sidebar}>
        <Link
          className={styles.brand}
          href="/demo/dashboard-directeur"
          aria-label="UNIVIA, vue générale"
          onClick={() => setActiveSection('overview')}
        >
          <span className={styles.brandMark}>U</span>
          <span className={styles.brandText}>
            <strong>UNIVIA</strong>
            <small>{activeRole === 'platform_admin' ? 'Administration SaaS' : 'Gestion universitaire'}</small>
          </span>
        </Link>

        <nav className={styles.navigation} aria-label={`Navigation — ${currentRole.label}`}>
          {roleNavItems.map((item) => (
            <button key={item.section} className={styles.navItem + (activeSection === item.section ? ' ' + styles.navItemActive : '')} type="button" aria-label={item.label} aria-current={activeSection === item.section ? 'page' : undefined} onClick={() => setActiveSection(item.section)}>
              <Icon name={item.icon} className={styles.navIcon} /><span>{item.label}</span>{activeSection === item.section && <span className={styles.activeMarker} />}
            </button>
          ))}
        </nav>

        <div className={styles.schoolCard}>
          <span className={styles.schoolIcon}><Icon name="school" /></span>
          <span className={styles.schoolText}>
            <strong>{currentRole.school}</strong>
            <small>{activeRole === 'platform_admin' ? 'Vue plateforme' : `Forfait ${currentPlan.label}`}</small>
          </span>
        </div>
      </aside>

      <div className={styles.workspace}>
        <header className={styles.topbar}>
          <div className={styles.breadcrumb}>
            <span>Établissement</span>
            <span className={styles.breadcrumbDivider}>/</span>
            <strong>{activeRole === 'platform_admin' ? 'Plateforme' : currentRole.short} · {activeMeta.title}</strong>
          </div>
          <div className={styles.topbarRight}>
            <span className={styles.dateContext}>{dateLabel}</span>
            <span className={styles.topbarDivider} />
            <div className={styles.notificationWrap} ref={notificationRef}>
              <button
                className={styles.notification}
                type="button"
                aria-label={unreadNotifications.length ? `Notifications : ${unreadNotifications.length} non lues` : 'Notifications'}
                aria-expanded={notificationOpen}
                aria-controls="director-demo-notifications"
                onClick={() => { setNotificationOpen((open) => !open); setAccountMenuOpen(false); }}
              >
                <Icon name="bell" />
                {unreadNotifications.length > 0 ? <span>{unreadNotifications.length}</span> : null}
              </button>
              {notificationOpen && (
                <section className={styles.notificationPanel} id="director-demo-notifications" role="dialog" aria-label="Notifications récentes">
                  <div className={styles.notificationPanelHeader}>
                    <div>
                      <h2>Notifications</h2>
                      <p>{unreadNotifications.length} non lue(s)</p>
                    </div>
                    <button
                      className={styles.notificationTextButton}
                      type="button"
                      onClick={markAllNotificationsRead}
                      disabled={!unreadNotifications.length}
                    >
                      Tout lire
                    </button>
                  </div>
                  <div className={styles.notificationPanelList}>
                    {DEMO_NOTIFICATIONS.map((notification) => {
                      const isRead = readNotificationIds.includes(notification.id);
                      return (
                        <article className={styles.notificationItem + (isRead ? '' : ' ' + styles.notificationItemUnread)} key={notification.id}>
                          <div className={styles.notificationItemBody}>
                            <div className={styles.notificationTitleRow}>
                              <strong>{notification.title}</strong>
                              {!isRead && <span className={styles.notificationUnreadDot} />}
                            </div>
                            <p>{notification.body}</p>
                            <small>{notification.time} · {notification.category}</small>
                          </div>
                          {!isRead && (
                            <button
                              className={styles.notificationTextButton}
                              type="button"
                              onClick={() => markNotificationRead(notification.id)}
                            >
                              Lire
                            </button>
                          )}
                        </article>
                      );
                    })}
                  </div>
                  <div className={styles.notificationPanelFooter}>
                    <button className={styles.notificationAllButton} type="button" onClick={openAllNotifications}>
                      Voir toutes les notifications
                    </button>
                  </div>
                </section>
              )}
            </div>
            <div className={styles.notificationWrap} ref={accountMenuRef}>
              <button
                className={styles.profile}
                type="button"
                onClick={() => { setAccountMenuOpen((open) => !open); setRoleSwitcherOpen(false); setNotificationOpen(false); }}
                aria-label="Ouvrir le menu du compte"
                aria-expanded={accountMenuOpen}
                aria-controls="director-demo-account-menu"
              >
                <span className={styles.avatar}>{currentRole.initials}</span>
                <span className={styles.profileText}>
                  <strong>{activeRole === 'platform_admin' ? 'Super Admin' : currentRole.short}</strong>
                  <small>{activeRole === 'platform_admin' ? 'Plateforme' : 'Établissement'}</small>
                </span>
                <Icon name="chevron" className={styles.profileChevron} />
              </button>
              {accountMenuOpen && (
                <section className={styles.notificationPanel + ' ' + styles.accountMenuPanel} id="director-demo-account-menu" role="menu" aria-label="Menu du compte">
                  <div className={styles.notificationPanelHeader}>
                    <div>
                      <h2>Espace compte</h2>
                      <p>{currentRole.label}</p>
                    </div>
                  </div>
                  <button className={styles.demoRoleToggle} type="button" aria-expanded={roleSwitcherOpen} aria-controls="demo-role-switcher" onClick={() => setRoleSwitcherOpen((open) => !open)}>
                    <Icon name="users" /><span>Changer de profil</span><small>{currentRole.short}</small><Icon name="chevron" className={roleSwitcherOpen ? styles.demoRoleToggleExpanded : ''} />
                  </button>
                  {roleSwitcherOpen && <div className={styles.demoRoleSwitcher} id="demo-role-switcher">
                    <div className={styles.demoRoleSwitcherHeading}>
                      <strong>Changer de profil</strong>
                      <small>Accès direct à la maquette, sans mot de passe</small>
                    </div>
                    {Object.entries(ROLE_PROFILES).map(([role, profile]) => (
                      <button key={role} type="button" role="menuitemradio" aria-checked={activeRole === role} className={activeRole === role ? styles.demoRoleActive : ''} onClick={() => selectDemoRole(role as RoleId)}>
                        <span className={styles.demoRoleAvatar}>{profile.initials}</span>
                        <span><strong>{profile.label}</strong><small>{profile.description}</small></span>
                        {activeRole === role ? <span className={styles.demoRoleCheck}>Actif</span> : null}
                      </button>
                    ))}
                  </div>}
                  <div className={styles.accountMenuList}>
                    <button type="button" role="menuitem" onClick={() => { setActiveSection('profile'); setAccountMenuOpen(false); }}>
                      <Icon name="account" />
                      <span><strong>Comptes</strong><small>Profil et informations du compte</small></span>
                    </button>
                    <button type="button" role="menuitem" onClick={() => { setActiveSection('settings'); setAccountMenuOpen(false); }}>
                      <Icon name="settings" />
                      <span><strong>Paramètres</strong><small>Préférences et sécurité</small></span>
                    </button>
                    <button type="button" role="menuitem" onClick={() => { setActiveSection('subscription'); setAccountMenuOpen(false); }}>
                      <Icon name="subscription" />
                      <span><strong>Abonnement</strong><small>Forfait et modules activés</small></span>
                    </button>
                  </div>
                </section>
              )}
            </div>
          </div>
        </header>

        <main className={styles.main}>
          {activeSection === 'overview' ? (
            <>
              <section key={activeSection + '-' + activeRole} className={styles.pageHeading}>
                <div>
                  <p className={styles.sectionEyebrow}>{currentRole.label.toUpperCase()} · ESPACE DE DÉMONSTRATION</p>
                  <h1>{activeRole === 'platform_admin' ? 'Pilotage de la plateforme' : activeRole === 'accountant' ? 'Vue financière' : activeRole === 'registrar' ? 'Pilotage de la scolarité' : activeRole === 'attendance_agent' ? 'Espace de pointage' : 'Vue générale'}</h1>
                  <p>{currentRole.description}</p>
                </div>
              </section>
              <section className={styles.roleContextStrip}><strong>Profil simulé : {currentRole.label}</strong><span>Forfait établissement : {activeRole === 'platform_admin' ? 'Vue multi-établissements' : currentPlan.label}</span><span>Les droits visibles résultent du rôle ET des modules du forfait.</span></section>

              {(activeRole === 'platform_admin' || activeRole === 'accountant') ? (
                <MetricStrip items={activeRole === 'platform_admin' ? [
                  { label: 'Établissements', value: '24', hint: 'Échantillon fictif' }, { label: 'Abonnements actifs', value: '19', hint: 'Démonstration' }, { label: 'Comptes plateforme', value: '6', hint: 'Démonstration' }, { label: 'Alertes système', value: '3', hint: 'À examiner' },
                ] : [
                  { label: 'Encaissements du mois', value: '48,5 M GNF', hint: 'Montant fictif' }, { label: 'Règlements à valider', value: '12', hint: 'Démonstration' }, { label: 'Soldes à suivre', value: '36', hint: 'Dossiers fictifs' }, { label: 'Reçus émis', value: '184', hint: 'Démonstration' },
                ]} />
              ) : null}
              {activeRole === 'school_admin' && <section className={styles.filters} aria-label="Filtres du registre">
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
                        <option key={className} value={className}>{className}</option>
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
                        <option key={course} value={course}>{course}</option>
                      ))}
                    </select>
                    <Icon name="chevron" className={styles.selectChevron} />
                  </span>
                </label>

                <button className={styles.refreshButton} type="button" onClick={refreshDemo}>
                  <Icon name="refresh" />
                  Actualiser
                </button>
              </section>}

              {refreshMessage && <p className={styles.refreshMessage} role="status">{refreshMessage}</p>}

              {activeRole === 'school_admin' && <section className={styles.kpiGrid} aria-label="Indicateurs de la journée">
                <article className={styles.kpi}>
                  <span className={styles.kpiIcon + ' ' + styles.kpiIconNavy}><Icon name="users" /></span>
                  <div className={styles.kpiText}>
                    <span>Effectif</span>
                    <strong key={totals.enrolled}>{formatNumber(totals.enrolled)}</strong>
                    <small>élèves inscrits</small>
                  </div>
                </article>
                <article className={styles.kpi + ' ' + styles.kpiPresent}>
                  <span className={styles.kpiIcon + ' ' + styles.kpiIconGreen}><Icon name="check" /></span>
                  <div className={styles.kpiText}>
                    <span>Présents</span>
                    <strong key={totals.present}>{formatNumber(totals.present)}</strong>
                    <small>{attendanceRate}% de l’effectif</small>
                  </div>
                </article>
                <article className={styles.kpi + ' ' + styles.kpiScans}>
                  <span className={styles.kpiIcon + ' ' + styles.kpiIconAmber}><Icon name="scan" /></span>
                  <div className={styles.kpiText}>
                    <span>Scans</span>
                    <strong key={totals.scans}>{formatNumber(totals.scans)}</strong>
                    <small>aujourd’hui</small>
                  </div>
                </article>
                <article className={styles.kpi + ' ' + styles.kpiCourses}>
                  <span className={styles.kpiIcon + ' ' + styles.kpiIconBlue}><Icon name="calendar" /></span>
                  <div className={styles.kpiText}>
                    <span>Cours prévus</span>
                    <strong key={totals.courses}>{formatNumber(totals.courses)}</strong>
                    <small>ce jour</small>
                  </div>
                </article>
              </section>}

              {activeRole === 'school_admin' && <section className={styles.registerPanel}>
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
                            <td className={styles.timeCell}>{row.start} – {row.end}</td>
                            <td className={styles.numeric}>
                              <span className={styles.statusPill + ' ' + styles.statusPresent}>
                                <Icon name="check" />
                                Présent ({formatNumber(row.present)})
                              </span>
                            </td>
                            <td className={styles.numeric}>
                              {row.absent === null ? (
                                <span className={styles.statusPill + ' ' + styles.statusPending}>En attente</span>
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
                  <div className={styles.emptyState}>Aucun cours pour cette sélection.</div>
                )}
              </section>}
              {activeRole === 'registrar' && <>
                <MetricStrip items={[
                  { label: 'Dossiers étudiants', value: '198', hint: 'Échantillon fictif' },
                  { label: 'Inscriptions à finaliser', value: '14', hint: 'À examiner' },
                  { label: 'Groupes pédagogiques', value: '12', hint: 'Organisation démo' },
                  { label: 'Évaluations en cours', value: '6', hint: 'Période fictive' },
                ]} />
                <ContentTable title="Dossiers à traiter" description="Vue Responsable scolarité — les décisions et transitions ne sont pas enregistrées." headers={['Dossier', 'Formation', 'Étape', 'État']} rows={[
                  ['ETU-DEMO-031', 'Licence 1 Gestion', 'Inscription administrative', 'À compléter'],
                  ['ETU-DEMO-044', 'Licence 2 Droit', 'Inscription pédagogique', 'À vérifier'],
                  ['ETU-DEMO-052', 'Master 1 Finance', 'Pièces du dossier', 'En attente'],
                ]} />
              </>}
              {activeRole === 'attendance_agent' && <>
                <MetricStrip items={[
                  { label: 'Scans du jour', value: '86', hint: 'Simulation' },
                  { label: 'Pointages confirmés', value: '82', hint: 'Réponse serveur fictive' },
                  { label: 'En attente', value: '4', hint: 'File locale fictive' },
                  { label: 'Séance active', value: '1', hint: 'Contexte de démonstration' },
                ]} />
                <ContentTable title="Derniers pointages" description="Historique synthétique de l'agent ; aucun événement n'est envoyé au serveur." headers={['Élève', 'Cours', 'Heure', 'Résultat']} rows={[
                  ['Mamadou Diallo', 'Comptabilité générale', '08:12', 'Confirmé'],
                  ['Aïssatou Bah', 'Comptabilité générale', '08:14', 'Confirmé'],
                  ['Ibrahima Camara', 'Comptabilité générale', '08:18', 'En attente'],
                ]} />
              </>}
              {activeRole === 'platform_admin' && <ContentTable title="Établissements supervisés" description="Données synthétiques — le Super Admin gère le service, pas les dossiers métier des écoles." headers={['Établissement', 'Forfait', 'État', 'Comptes']} rows={[
                ['Université de démonstration', 'Établissement+', 'Actif', '42'], ['Institut supérieur Alpha', 'Professionnel', 'Actif', '18'], ['Campus Beta', 'Essentiel', 'Période de grâce', '7'],
              ]} />}
              {activeRole === 'accountant' && <ContentTable title="Règlements à traiter" description="Échantillon comptable fictif, visible uniquement dans ce profil de démonstration." headers={['Référence', 'Dossier', 'Montant déclaré', 'État']} rows={[
                ['PAY-DEMO-041', 'Dossier étudiant 041', '850 000 GNF', 'À valider'], ['PAY-DEMO-042', 'Dossier étudiant 042', '400 000 GNF', 'À valider'], ['PAY-DEMO-043', 'Dossier étudiant 043', '1 200 000 GNF', 'Confirmé'],
              ]} />}
              <DashboardInsights key={activeRole} role={activeRole} />
            </>
          ) : (
            <>
              <section key={activeSection + '-' + activeRole} className={styles.pageHeading}>
                <div>
                  <p className={styles.sectionEyebrow}>ESPACE DE DÉMONSTRATION</p>
                  <h1>{activeMeta.title}</h1>
                  <p>{activeMeta.description}</p>
                </div>
              </section>

              <DashboardSectionCharts key={activeRole + '-' + activeSection} role={activeRole} section={activeSection} />

              {activeSection === 'absences' && (
                <>
                  <MetricStrip items={[
                    { label: 'Absences listées', value: String(DEMO_ABSENCES.length), hint: 'Sur les cours affichés' },
                    { label: 'À justifier', value: '2', hint: 'Dossiers à examiner' },
                    { label: 'Justifiées', value: '1', hint: 'Statut enregistré' },
                  ]} />
                  <ContentTable
                    title="Suivi des absences"
                    description="Liste fictive — journée du 8 décembre 2026."
                    headers={['Élève', 'Classe', 'Cours', 'Horaire', 'Statut']}
                    rows={DEMO_ABSENCES.map((item) => [
                      item.student,
                      item.className,
                      item.course,
                      item.time,
                      <span key={`absence-${item.student}`} className={
                        styles.statusPill + ' ' +
                        (item.status === 'Justifiée' ? styles.statusPresent : item.status === 'En attente' ? styles.statusPending : styles.statusAbsent)
                      }>{item.status}</span>,
                    ])}
                  />
                </>
              )}

              {activeSection === 'academic' && (
                <>
                  <div className={styles.tabBar} role="tablist" aria-label="Gestion académique">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={academicTab === 'classes'}
                      className={styles.tabButton + (academicTab === 'classes' ? ' ' + styles.tabButtonActive : '')}
                      onClick={() => setAcademicTab('classes')}
                    >
                      Classes
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={academicTab === 'courses'}
                      className={styles.tabButton + (academicTab === 'courses' ? ' ' + styles.tabButtonActive : '')}
                      onClick={() => setAcademicTab('courses')}
                    >
                      Cours
                    </button>
                  </div>
                  {academicTab === 'classes' ? (
                    <ContentTable
                      title="Classes enregistrées"
                      description="Effectifs et organisation par formation."
                      headers={['Classe', 'Niveau', 'Formation', 'Élèves', 'Cours']}
                      rows={DEMO_CLASSES.map((item) => [
                        item.name,
                        item.level,
                        item.field,
                        formatNumber(item.students),
                        formatNumber(item.courses),
                      ])}
                    />
                  ) : (
                    <ContentTable
                      title="Cours programmés"
                      description="Exemples de cours associés aux classes."
                      headers={['Cours', 'Classe', 'Enseignant', 'Salle', 'Horaire']}
                      rows={DEMO_COURSES.map((item) => [
                        item.name,
                        item.className,
                        item.teacher,
                        item.room,
                        item.time,
                      ])}
                    />
                  )}
                </>
              )}

              {activeSection === 'students-qr' && (
                <>
                  <div className={styles.tabBar} role="tablist" aria-label="Élèves et cartes QR">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={studentQrTab === 'students'}
                      className={styles.tabButton + (studentQrTab === 'students' ? ' ' + styles.tabButtonActive : '')}
                      onClick={() => setStudentQrTab('students')}
                    >
                      Élèves
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={studentQrTab === 'qr'}
                      className={styles.tabButton + (studentQrTab === 'qr' ? ' ' + styles.tabButtonActive : '')}
                      onClick={() => setStudentQrTab('qr')}
                    >
                      Cartes QR
                    </button>
                  </div>
                  {studentQrTab === 'students' ? (
                    <>
                      <MetricStrip items={[
                        { label: 'Élèves listés', value: String(DEMO_STUDENTS.length), hint: 'Échantillon fictif' },
                        { label: 'Classes', value: String(DEMO_CLASSES.length), hint: 'Dans cette maquette' },
                        { label: 'Dossiers à compléter', value: '1', hint: 'Exemple de statut' },
                      ]} />
                      <ContentTable
                        title="Dossiers élèves"
                        description="Échantillon fictif — aucune donnée personnelle réelle."
                        headers={['Matricule', 'Élève', 'Classe', 'Dossier']}
                        rows={DEMO_STUDENTS.map((item) => [
                          <span key={`matricule-${item.id}`} className={styles.codeCell}>{item.id}</span>,
                          item.name,
                          item.className,
                          <span key={`student-status-${item.id}`} className={styles.statusPill + ' ' + (item.status === 'Inscrit' ? styles.statusPresent : styles.statusPending)}>{item.status}</span>,
                        ])}
                      />
                    </>
                  ) : (
                    <>
                      <MetricStrip items={[
                        { label: 'Cartes listées', value: String(DEMO_QR_CARDS.length), hint: 'Échantillon fictif' },
                        { label: 'Émises', value: '3', hint: 'Statut de démonstration' },
                        { label: 'À imprimer', value: '1', hint: 'Statut de démonstration' },
                      ]} />
                      <ContentTable
                        title="Cartes élèves"
                        description="Référence et état de préparation — les QR réels ne sont pas générés dans cette maquette."
                        headers={['Référence QR', 'Élève', 'Classe', 'Statut']}
                        rows={DEMO_QR_CARDS.map((item) => [
                          <span key={`qr-code-${item.code}`} className={styles.codeCell}>{item.code}</span>,
                          item.name,
                          item.className,
                          <span key={`qr-status-${item.code}`} className={styles.statusPill + ' ' + (item.status === 'Émise' ? styles.statusPresent : styles.statusPending)}>{item.status}</span>,
                        ])}
                      />
                    </>
                  )}
                </>
              )}

              {activeSection === 'school-life' && (
                <>
                  <div className={styles.sectionNotice}>
                    <strong>Aperçu de démonstration.</strong>
                    <span>Les règles et grilles de frais ci-dessous sont fictives. La définition complète du module Scolarité reste à cadrer.</span>
                  </div>
                  <ContentTable
                    title="Grilles de frais scolaires"
                    description="Exemples de tarifs par niveau et période."
                    headers={['Libellé', 'Périmètre', 'Montant indicatif', 'Période']}
                    rows={DEMO_FEES.map((item) => [
                      item.name,
                      item.className,
                      <span key={`fee-${item.className}-${item.name}`} className={styles.moneyCell}>{item.amount}</span>,
                      item.period,
                    ])}
                  />
                </>
              )}

              {activeSection === 'accounting' && (activeRole === 'accountant' ? (
                <ContentTable title="Journal des règlements" description="Données comptables fictives — cet écran n'est accessible qu'au profil Comptable dans la maquette." headers={['Référence', 'Dossier', 'Montant', 'Moyen', 'État']} rows={[
                  ['PAY-DEMO-041', 'Dossier 041', '850 000 GNF', 'Virement', 'À valider'], ['PAY-DEMO-042', 'Dossier 042', '400 000 GNF', 'Espèces', 'À valider'], ['PAY-DEMO-043', 'Dossier 043', '1 200 000 GNF', 'Mobile money', 'Confirmé'],
                ]} />
              ) : (
                <section className={styles.accessNotice}>
                  <div className={styles.accessIcon}><Icon name="wallet" /></div>
                  <div>
                    <h2>Données comptables détaillées non affichées</h2>
                    <p>
                      Cette maquette du Directeur ne présente ni paiements individuels, ni reçus, ni dépenses détaillées.
                      Leur consultation dépend des permissions du rôle Comptabilité.
                    </p>
                    <p>
                      Les grilles de frais scolaires sont consultables séparément dans la rubrique Scolarité.
                    </p>
                  </div>
                </section>
              ))}

              {activeSection === 'profile' && (
                <>
                  <section className={styles.accountProfilePanel}>
                    <div className={styles.accountIdentity}>
                      <span className={styles.accountAvatar}>{currentRole.initials}</span>
                      <div>
                        <p className={styles.sectionEyebrow}>COMPTE DE DÉMONSTRATION</p>
                        <h2>{activeRole === 'platform_admin' ? 'Super Admin de démonstration' : currentRole.label}</h2>
                        <span>{currentRole.description}</span>
                      </div>
                    </div>
                    <div className={styles.accountInfoGrid}>
                      <div><span>Adresse e-mail</span><strong>{DEMO_ACCOUNT.email}</strong></div>
                      <div><span>Rôle actif</span><strong>{currentRole.label}</strong></div>
                      <div><span>Contexte</span><strong>{currentRole.school}</strong></div>
                    </div>
                  </section>
                  <div className={styles.sectionNotice}>
                    <strong>Profil fictif.</strong>
                    <span>Ces informations servent uniquement à montrer où se trouveront le compte connecté et son rattachement dans le produit. Elles ne correspondent pas à un utilisateur réel.</span>
                  </div>
                </>
              )}

              {activeSection === 'settings' && (
                <>
                  <section className={styles.registerPanel}>
                    <div className={styles.panelHeader}>
                      <div>
                        <h2>Préférences de l’établissement</h2>
                        <p>Réglages locaux de démonstration : aucune modification n’est envoyée au serveur.</p>
                      </div>
                    </div>
                    <div className={styles.settingsForm}>
                      <label className={styles.settingsField}>
                        <span>Langue de l’interface</span>
                        <select value={demoLanguage} onChange={(event) => { setDemoLanguage(event.target.value); setSettingsNotice(''); }}>
                          <option>Français</option>
                          <option>English</option>
                        </select>
                      </label>
                      <label className={styles.settingsField}>
                        <span>Fuseau horaire</span>
                        <select value={demoTimezone} onChange={(event) => { setDemoTimezone(event.target.value); setSettingsNotice(''); }}>
                          <option value="Africa/Conakry">Africa/Conakry</option>
                          <option value="UTC">UTC</option>
                          <option value="Europe/Paris">Europe/Paris</option>
                        </select>
                      </label>
                      <label className={styles.settingsField}>
                        <span>Devise d’affichage</span>
                        <select value={demoCurrency} onChange={(event) => { setDemoCurrency(event.target.value); setSettingsNotice(''); }}>
                          <option value="GNF">GNF — Franc guinéen</option>
                          <option value="EUR">EUR — Euro</option>
                          <option value="USD">USD — Dollar américain</option>
                        </select>
                      </label>
                      <div className={styles.settingsAction}>
                        <button
                          className={styles.refreshButton}
                          type="button"
                          onClick={() => setSettingsNotice('Préférences mises à jour dans cette maquette uniquement.')}
                        >
                          Enregistrer les préférences
                        </button>
                        {settingsNotice && <p role="status">{settingsNotice}</p>}
                      </div>
                    </div>
                  </section>
                  <section className={styles.accountSecurityPanel}>
                    <div>
                      <h2>Sécurité du compte</h2>
                      <p>La modification réelle du mot de passe et les paramètres de sécurité restent dans l’espace sécurisé du compte. Aucune opération de sécurité n’est simulée ici.</p>
                    </div>
                    <span className={styles.statusPill + ' ' + styles.statusPending}>Consultation seulement</span>
                  </section>
                </>
              )}

              {activeSection === 'subscription' && (
                <>
                  <section className={styles.subscriptionPanel}>
                    <div className={styles.subscriptionPanelHeader}>
                      <div>
                        <p className={styles.sectionEyebrow}>GESTION DE L’ABONNEMENT · DÉMONSTRATION</p>
                        <h2>Forfait {currentPlan.label}</h2>
                        <p>{currentPlan.description} Les changements sont locaux à la maquette.</p>
                      </div>
                      <span className={styles.statusPill + ' ' + styles.statusPresent}>Actif · fictif</span>
                    </div>
                    <div className={styles.subscriptionFacts}>
                      <div><span>Cycle de facturation</span><strong>Annuel · exemple</strong></div>
                      <div><span>Modules inclus</span><strong>{currentPlan.modules.map((module) => MODULE_LABELS[module] ?? module).join(', ')}</strong></div>
                      <div><span>Prochaine échéance</span><strong>Non renseignée</strong></div>
                    </div>
                    <div className={styles.sectionNotice}>
                      <strong>Limite de la maquette.</strong>
                      <span>Les changements de forfait, le paiement et les factures réelles ne sont pas exécutés depuis cet écran de démonstration.</span>
                    </div>
                  </section>
                  <section className={styles.planChooser} aria-label="Changer le forfait de démonstration">
                    <div><strong>Simuler un autre abonnement</strong><p>Offres fictives de démonstration : le forfait filtre les modules, sans modifier les permissions du rôle ni représenter une tarification commerciale validée.</p></div>
                    <div className={styles.planChooserButtons}>{Object.entries(PLAN_PROFILES).map(([plan, profile]) => <button type="button" key={plan} className={activePlan === plan ? styles.planChoiceActive : ''} onClick={() => selectDemoPlan(plan as PlanId)}><strong>{profile.label}</strong><small>{profile.modules.length} modules</small></button>)}</div>
                  </section>
                  <MetricStrip items={[
                    { label: 'Utilisateurs', value: `8 / ${currentPlan.quotas.users}`, hint: 'Quota fictif' },
                    { label: 'Élèves', value: `198 / ${currentPlan.quotas.students}`, hint: 'Quota fictif' },
                    { label: 'Stockage', value: `1,2 / ${currentPlan.quotas.storage}`, hint: 'Quota fictif' },
                  ]} />
                </>
              )}

              {activeSection === 'team' && <ContentTable title="Membres de l’établissement" description="Comptes fictifs. Les changements de rôle ne sont pas enregistrés dans le système réel." headers={['Membre', 'Fonction', 'Accès', 'État']} rows={[
                ['Aminata Diallo', 'Responsable scolarité', 'Dossiers & inscriptions', 'Actif'], ['Mamadou Camara', 'Comptable', 'Finance', 'Actif'], ['Fatou Bah', 'Agent de pointage', 'Scanner QR', 'Actif'], ['Ibrahima Barry', 'Enseignant', 'Cours affectés', 'Actif'],
              ]} />}
              {activeSection === 'reports' && <><MetricStrip items={[{ label: 'Présence moyenne', value: '87 %', hint: 'Fictif' }, { label: 'Inscriptions', value: '198', hint: 'Fictif' }, { label: 'Cours réalisés', value: '42', hint: 'Fictif' }, { label: 'Alertes', value: '8', hint: 'Fictif' }]} /><ContentTable title="Rapports disponibles" description="Exports d’exemple, filtrés selon le profil et les modules autorisés." headers={['Rapport', 'Période', 'Format', 'Disponibilité']} rows={[
                ['Synthèse des présences', 'Décembre 2026', 'CSV', 'Disponible'], ['État des inscriptions', 'Année 2026–2027', 'PDF', 'Aperçu uniquement'], ['Activité académique', 'Semestre 1', 'PDF', 'Aperçu uniquement'],
              ]} /></>}
              {activeSection === 'exams' && <ContentTable title="Évaluations & résultats" description="Aperçu des évaluations ; les calculs, délibérations et publications officielles ne sont pas exécutés." headers={['Évaluation', 'Formation', 'Période', 'État']} rows={[
                ['Contrôle continu — UE 101', 'Licence 1 Gestion', 'Semestre 1', 'Notes en saisie'], ['Examen — UE 204', 'Licence 2 Gestion', 'Semestre 1', 'À corriger'], ['Délibération — L1 Droit', 'Licence 1 Droit', 'Semestre 1', 'Non publiée'],
              ]} />}
              {activeSection === 'scanner' && <section className={styles.scannerDemoPanel}><div className={styles.scannerDemoFrame + (scanSimulationCount > 0 ? ' ' + styles.scannerDemoFrameResult : '')}>{scanSimulationCount > 0 && <span key={scanSimulationCount} className={styles.scannerSweep} aria-hidden="true" />}<Icon key={scanSimulationCount} name="scan" /><strong>Zone de lecture QR</strong><span>Simulation visuelle — caméra désactivée</span></div><div><h2>Pointage de démonstration</h2><p>Choisis un contexte puis simule la lecture d’une carte. Aucun pointage n’est enregistré.</p><label className={styles.settingsField}>Séance<select defaultValue="Comptabilité générale — L1 Gestion"><option>Comptabilité générale — L1 Gestion</option><option>Marketing fondamental — L2 Gestion</option></select></label><button type="button" className={styles.refreshButton} onClick={() => { setScanSimulationCount((count) => count + 1); setRefreshMessage('Scan simulé : élève identifié, confirmation serveur non exécutée.'); }}>Simuler un scan QR</button>{refreshMessage.startsWith('Scan simulé') && <p key={refreshMessage + scanSimulationCount} role="status">{refreshMessage}</p>}</div></section>}
              {activeSection === 'platform-schools' && <ContentTable title="Portefeuille des établissements" description="Administration de la plateforme uniquement." headers={['Établissement', 'Identifiant', 'Forfait', 'État']} rows={[
                ['Université de démonstration', 'univ-demo', 'Établissement+', 'Actif'], ['Institut supérieur Alpha', 'alpha', 'Professionnel', 'Actif'], ['Campus Beta', 'beta', 'Essentiel', 'En grâce'],
              ]} />}
              {activeSection === 'platform-accounts' && <ContentTable title="Comptes plateforme" description="Comptes fictifs du service SaaS — aucun accès implicite aux données métier des établissements." headers={['Compte', 'Rôle plateforme', 'Dernière activité', 'État']} rows={[
                ['admin@univia.demo', 'Super Admin', 'Aujourd’hui', 'Actif'], ['support@univia.demo', 'Support autorisé', 'Hier', 'Actif'],
              ]} />}
              {activeSection === 'platform-subscriptions' && <ContentTable title="Abonnements SaaS" description="Vue agrégée des offres, modules et statuts de facturation fictifs." headers={['Établissement', 'Offre', 'Cycle', 'État']} rows={[
                ['Université de démonstration', 'Établissement+', 'Annuel', 'Actif'], ['Institut supérieur Alpha', 'Professionnel', 'Mensuel', 'Actif'], ['Campus Beta', 'Essentiel', 'Mensuel', 'En grâce'],
              ]} />}
              {activeSection === 'platform-activity' && <ContentTable title="Journal d’activité plateforme" description="Événements synthétiques non modifiables dans cette maquette." headers={['Événement', 'Acteur', 'Date', 'Résultat']} rows={[
                ['Création établissement', 'Super Admin', '08/12/2026', 'Réussi'], ['Changement de forfait', 'Super Admin', '07/12/2026', 'Réussi'], ['Invitation support', 'Super Admin', '06/12/2026', 'En attente'],
              ]} />}
              {activeSection === 'notifications' && (
                <ContentTable
                  title="Centre de notifications"
                  description="Notifications de démonstration — les actions de lecture restent locales à cette page."
                  headers={['Notification', 'Catégorie', 'Heure', 'État', 'Action']}
                  rows={DEMO_NOTIFICATIONS.map((notification) => {
                    const isRead = readNotificationIds.includes(notification.id);
                    return [
                      <strong key={`notification-title-${notification.id}`}>{notification.title}<small className={styles.notificationDescription}>{notification.body}</small></strong>,
                      notification.category,
                      notification.time,
                      <span key={`notification-status-${notification.id}`} className={styles.statusPill + ' ' + (isRead ? styles.statusPresent : styles.statusPending)}>{isRead ? 'Lue' : 'Non lue'}</span>,
                      isRead ? '—' : (
                        <button
                          key={`notification-action-${notification.id}`}
                          className={styles.notificationTextButton}
                          type="button"
                          onClick={() => markNotificationRead(notification.id)}
                        >
                          Marquer comme lue
                        </button>
                      ),
                    ];
                  })}
                />
              )}

            </>
          )}

          <p className={styles.demoNote}>Maquette multi-profils · Données synthétiques · Aucun mot de passe · Les rôles et forfaits simulés ne modifient aucun accès réel</p>
        </main>
      </div>
    </div>
  );
}
