'use client';

import { useState } from 'react';
import styles from './DirectorDashboard.module.css';

/**
 * UNIVIA — Maquette du dashboard Directeur (Enterprise SaaS desktop).
 *
 * Cible : résolution 1440 × 1000 px, compatible 1280–1920 px.
 * Architecture : sidebar persistante 240 px, topbar 64 px, grille 12 colonnes,
 * densité professionnelle, contenu plein écran.
 *
 * ESPACE DE DÉMONSTRATION ISOLÉ :
 * - Toutes les données ci-dessous sont DES DONNES FICTIVES de démonstration,
 *   clairement identifiées. Elles ne proviennent d'aucune API de production.
 * - Aucun appel réseau n'est effectué depuis ce composant.
 * - Les interactions sont des maquettes : elles ne changent aucune donnée.
 *
 * Ce composant est destiné à l'évaluation UX/UI avant intégration définitive.
 */

// ---------------------------------------------------------------------------
// Données de démonstration (fixtures synthétiques)
// ---------------------------------------------------------------------------

const DEMO_SCHOOL = {
  name: 'Institut Supérieur de Management de Conakry',
  slug: 'ism-conakry',
  academicYear: '2026-2027',
};

const DEMO_USER = {
  name: 'Amara Diallo',
  role: "Directeur d'établissement",
  initials: 'AD',
};

const DEMO_NOTIFICATIONS_UNREAD = 4;

// Cartes « À traiter maintenant » — file de tâches opérationnelles (démonstration).
const DEMO_TRIAGE = [
  {
    id: 'admissions-pending',
    type: 'Admissions',
    problem: '7 candidatures en attente',
    detail: 'Dossiers incomplets ou pièces manquantes à vérifier.',
    priority: 'high',
    action: 'Traiter les candidatures',
    icon: '📂',
  },
  {
    id: 'finance-overdue',
    type: 'Finances',
    problem: '12 étudiants en impayés',
    detail: "Solde dû non réglé pour l'année 2026-2027.",
    priority: 'high',
    action: 'Voir les impayés',
    icon: '💶',
  },
  {
    id: 'attendance-missing',
    type: 'Vie scolaire',
    problem: '3 cours sans appel',
    detail: 'Présences non saisies pour la journée.',
    priority: 'medium',
    action: 'Saisir les présences',
    icon: '✅',
  },
  {
    id: 'notification-urgent',
    type: 'Notifications',
    problem: '4 notifications non lues',
    detail: 'Alertes nécessitant une action de la direction.',
    priority: 'medium',
    action: 'Ouvrir les notifications',
    icon: '🔔',
  },
] as const;

// Indicateurs de performance — 4 KPI sur une seule rangée (démonstration).
const DEMO_KPIS = [
  {
    id: 'effectif',
    label: 'Effectif étudiant',
    value: '1 248',
    trend: 'up',
    trendLabel: '+3,2 % vs mois dernier',
    icon: '🎓',
    bg: 'var(--univia-navy)',
    footer: 'Dossiers actifs',
  },
  {
    id: 'inscriptions',
    label: 'Inscriptions en cours',
    value: '86',
    trend: 'up',
    trendLabel: '+12 cette semaine',
    icon: '📝',
    bg: 'var(--univia-navy)',
    footer: 'Admissions ouvertes',
  },
  {
    id: 'presence',
    label: 'Taux de présence',
    value: '91 %',
    trend: 'down',
    trendLabel: '-2 pts vs semaine passée',
    icon: '✅',
    bg: 'var(--univia-navy)',
    footer: 'Moyenne des cours',
  },
  {
    id: 'finance',
    label: 'Situation financière',
    value: '48 250 000 GNF',
    trend: 'neutral',
    trendLabel: 'Solde net consolidé',
    icon: '💶',
    bg: 'var(--univia-success)',
    footer: 'Encaissements − dépenses',
  },
] as const;

// Situation financière (démonstration).
const DEMO_FINANCE = [
  {
    label: 'Encaissements',
    value: '62 400 000 GNF',
    change: 'up',
    changeLabel: '+8 % ce mois',
  },
  {
    label: 'Dépenses',
    value: '14 150 000 GNF',
    change: 'down',
    changeLabel: '+5 % ce mois',
  },
  {
    label: 'Impayés',
    value: '12 élèves',
    change: 'down',
    changeLabel: 'En cours de recouvrement',
  },
  {
    label: 'Solde net',
    value: '48 250 000 GNF',
    change: 'neutral',
    changeLabel: 'Équilibré',
  },
] as const;

// Activité récente (démonstration).
const DEMO_ACTIVITY = [
  {
    action: 'Nouvelle inscription',
    meta: 'Kadiatou Touré · Licence 1 Gestion',
    time: '14:32',
    icon: '📝',
    status: 'ok',
  },
  {
    action: 'Paiement enregistré',
    meta: '2 500 000 GNF · Frais de scolarité',
    time: '13:45',
    icon: '💶',
    status: 'ok',
  },
  {
    action: 'Candidature validée',
    meta: 'Moussa Camara · Admission 2026',
    time: '11:10',
    icon: '✅',
    status: 'ok',
  },
  {
    action: "Nouveau membre d'équipe",
    meta: 'Fatoumata Bah · Comptable',
    time: '09:05',
    icon: '👥',
    status: 'ok',
  },
] as const;

// Données opérationnelles — tableau desktop (démonstration).
const DEMO_OPERATIONS = [
  {
    type: 'Candidature',
    nom: 'Aïcha Sankaré',
    filière: 'Licence 3 Comptabilité',
    statut: 'En attente',
    date: '07/12/2026',
  },
  {
    type: 'Inscription',
    nom: 'Kadiatou Touré',
    filière: 'Licence 1 Gestion',
    statut: 'Validée',
    date: '07/12/2026',
  },
  {
    type: 'Paiement',
    nom: 'Moussa Camara',
    filière: 'Master 2 Finance',
    statut: 'À vérifier',
    date: '06/12/2026',
  },
  {
    type: 'Inscription',
    nom: 'Ibrahima Diallo',
    filière: 'Licence 2 Droit',
    statut: 'Validée',
    date: '06/12/2026',
  },
  {
    type: 'Candidature',
    nom: 'Fatoumata Bah',
    filière: 'Master 1 RH',
    statut: 'En attente',
    date: '05/12/2026',
  },
] as const;

// Notifications fonctionnelles (démonstration).
const DEMO_NOTIFICATIONS = [
  {
    id: 'n1',
    title: '7 candidatures en attente de traitement',
    body: 'Dossiers incomplets ou pièces manquantes à vérifier.',
    time: '14:32',
    icon: '📂',
    unread: true,
    href: '/ism-conakry/admissions',
  },
  {
    id: 'n2',
    title: '12 étudiants présentent des impayés',
    body: "Solde dû non réglé pour l'année académique 2026-2027.",
    time: '13:45',
    icon: '💶',
    unread: true,
    href: '/ism-conakry/accounting',
  },
  {
    id: 'n3',
    title: '3 cours sans appel effectué',
    body: 'Présences non saisies pour la journée du jour.',
    time: '11:10',
    icon: '✅',
    unread: true,
    href: '/ism-conakry/school-life',
  },
  {
    id: 'n4',
    title: "Nouveau membre d'équipe invité",
    body: 'Fatoumata Bah · Comptable',
    time: '09:05',
    icon: '👥',
    unread: true,
    href: '/ism-conakry/team',
  },
] as const;

// ---------------------------------------------------------------------------
// Vues de section (contenu affiché selon la navigation latérale)
// ---------------------------------------------------------------------------

function StudentsView() {
  return (
    <div className={styles.contentWrap}>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleBlock}>
          <p className={styles.pageEyebrow}>GESTION DES ÉTUDIANTS</p>
          <h1 className={styles.pageTitle}>Dossiers étudiants</h1>
          <p className={styles.pageLead}>
            Consultez et gérez l’ensemble des dossiers élèves de l’établissement.
          </p>
        </div>
        <div className={styles.pageActions}>
          <button className={styles.btnPrimary} onClick={() => {}}>
            <span aria-hidden="true">+</span> Nouvel étudiant
          </button>
          <button className={styles.btnOutline} onClick={() => {}}>
            <span aria-hidden="true">⬇</span> Importer
          </button>
        </div>
      </header>
      <div className={styles.grid12}>
        <div className={styles.span4}>
          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <h2 className={styles.panelTitle}>Effectif</h2>
            </div>
            <div className={styles.panelBody}>
              <div className={styles.statMini}>
                <div>
                  <span className={styles.statMiniLabel}>Étudiants actifs</span>
                  <span className={styles.statMiniValue}>1 248</span>
                </div>
                <span className={styles.statMiniChange} style={{ color: 'var(--univia-success)' }}>
                  +3,2 % ce mois
                </span>
              </div>
              <div className={styles.statMini} style={{ marginTop: 12 }}>
                <div>
                  <span className={styles.statMiniLabel}>Nouveaux ce mois</span>
                  <span className={styles.statMiniValue}>86</span>
                </div>
                <span className={styles.statMiniChange} style={{ color: 'var(--univia-success)' }}>
                  +12 inscriptions
                </span>
              </div>
            </div>
          </div>
        </div>
        <div className={styles.span8}>
          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <h2 className={styles.panelTitle}>Liste des étudiants</h2>
            </div>
            <div className={styles.panelBody}>
              <div className={styles.tableWrap}>
                <table className={styles.dataTable} aria-label="Étudiants">
                  <thead>
                    <tr>
                      <th>Nom</th>
                      <th>Classe</th>
                      <th>Statut</th>
                      <th style={{ textAlign: 'right' }}>Dernière présence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      {
                        nom: 'Kadiatou Touré',
                        classe: 'Licence 1 Gestion',
                        statut: 'Actif',
                        presence: 'Aujourd’hui, 09:15',
                      },
                      {
                        nom: 'Moussa Camara',
                        classe: 'Master 2 Finance',
                        statut: 'Actif',
                        presence: 'Hier, 14:30',
                      },
                      {
                        nom: 'Ibrahima Diallo',
                        classe: 'Licence 2 Droit',
                        statut: 'Actif',
                        presence: '05/12/2026',
                      },
                      {
                        nom: 'Aïcha Sankaré',
                        classe: 'Licence 3 Comptabilité',
                        statut: 'En attente',
                        presence: '—',
                      },
                      {
                        nom: 'Fatoumata Bah',
                        classe: 'Master 1 RH',
                        statut: 'Actif',
                        presence: '04/12/2026',
                      },
                    ].map((row, i) => (
                      <tr key={i}>
                        <td>{row.nom}</td>
                        <td>{row.classe}</td>
                        <td>
                          <span className={`dataStatus ${row.statut === 'Actif' ? 'ok' : 'warn'}`}>
                            {row.statut}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>{row.presence}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TeachingView() {
  return (
    <div className={styles.contentWrap}>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleBlock}>
          <p className={styles.pageEyebrow}>ENSEIGNEMENT · LMD</p>
          <h1 className={styles.pageTitle}>Structure académique</h1>
          <p className={styles.pageLead}>
            Pilotez les filières, les cours et les présences de l’établissement.
          </p>
        </div>
        <div className={styles.pageActions}>
          <button className={styles.btnPrimary} onClick={() => {}}>
            <span aria-hidden="true">+</span> Nouveau cours
          </button>
          <button className={styles.btnOutline} onClick={() => {}}>
            <span aria-hidden="true">📅</span> Emploi du temps
          </button>
        </div>
      </header>
      <div className={styles.grid12}>
        <div className={styles.span6}>
          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <h2 className={styles.panelTitle}>Filières et cours</h2>
            </div>
            <div className={styles.panelBody}>
              <div className={styles.triageList}>
                {[
                  ['Licence Gestion', 24, 4],
                  ['Licence Droit', 18, 2],
                  ['Master Finance', 12, 1],
                  ['Master RH', 8, 0],
                ].map(([name, courses, pending], i) => (
                  <div key={i} className={styles.triageRow}>
                    <span className={styles.triageIcon} aria-hidden="true">
                      📚
                    </span>
                    <div className={styles.triageBody}>
                      <span className={styles.triageProblem}>{name}</span>
                      <span className={styles.triageDetail}>{courses} cours programmés</span>
                    </div>
                    <div className={styles.triageMeta}>
                      <span className={`${styles.triagePill} ${styles.low}`}>
                        {pending} en attente
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className={styles.span6}>
          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <h2 className={styles.panelTitle}>Saisie des présences</h2>
            </div>
            <div className={styles.panelBody}>
              <div className={styles.statMini}>
                <div>
                  <span className={styles.statMiniLabel}>Appels à effectuer</span>
                  <span className={styles.statMiniValue}>3</span>
                </div>
                <span className={styles.statMiniChange} style={{ color: 'var(--univia-danger)' }}>
                  Non saisis aujourd’hui
                </span>
              </div>
              <p className={styles.sectionLead} style={{ marginTop: 16 }}>
                Les cours en attente de saisie d’appel apparaissent ci-dessous.
              </p>
              <div className={styles.emptyState}>
                <span className={styles.emptyStateIcon} aria-hidden="true">
                  ✅
                </span>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--univia-ink-soft)' }}>
                  Aucun appel en attente pour le moment.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function FinanceView() {
  return (
    <div className={styles.contentWrap}>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleBlock}>
          <p className={styles.pageEyebrow}>FINANCES · COMPTABILITÉ</p>
          <h1 className={styles.pageTitle}>Situation financière</h1>
          <p className={styles.pageLead}>
            Suivi des encaissements, des dépenses et des impayés de l’établissement.
          </p>
        </div>
        <div className={styles.pageActions}>
          <button className={styles.btnPrimary} onClick={() => {}}>
            <span aria-hidden="true">💶</span> Enregistrer un paiement
          </button>
          <button className={styles.btnOutline} onClick={() => {}}>
            <span aria-hidden="true">📊</span> Rapport financier
          </button>
        </div>
      </header>
      <div className={styles.kpiGrid}>
        {[
          {
            label: 'Encaissements ce mois',
            value: '62 400 000 GNF',
            trend: 'up',
            trendLabel: '+8 %',
            footer: 'Recettes scolaires',
            bg: 'var(--univia-success)',
            icon: '💶',
          },
          {
            label: 'Dépenses ce mois',
            value: '14 150 000 GNF',
            trend: 'down',
            trendLabel: '+5 %',
            footer: 'Charges opérationnelles',
            bg: 'var(--univia-navy)',
            icon: '💸',
          },
          {
            label: 'Solde net',
            value: '48 250 000 GNF',
            trend: 'neutral',
            trendLabel: 'Équilibré',
            footer: 'Encaissements − dépenses',
            bg: 'var(--univia-success)',
            icon: '🏦',
          },
          {
            label: 'Impayés',
            value: '12 élèves',
            trend: 'down',
            trendLabel: 'En recouvrement',
            footer: 'Solde dû non réglé',
            bg: 'var(--univia-navy)',
            icon: '⚠',
          },
        ].map((kpi, i) => (
          <article key={i} className={styles.kpiCard}>
            <span className={styles.kpiIcon} aria-hidden="true" style={{ background: kpi.bg }}>
              {kpi.icon}
            </span>
            <div className={styles.kpiBody}>
              <p className={styles.kpiLabel}>{kpi.label}</p>
              <p className={styles.kpiValue}>{kpi.value}</p>
              <div
                className={`${styles.kpiTrend} ${styles[kpi.trend]}`}
                aria-label={kpi.trendLabel}
              >
                <span className={styles.kpiTrendDot} aria-hidden="true"></span>
                {kpi.trendLabel}
              </div>
              <p className={styles.kpiFooter}>{kpi.footer}</p>
            </div>
          </article>
        ))}
      </div>
      <div className={styles.grid12} style={{ marginTop: 20 }}>
        <div className={styles.span8}>
          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <h2 className={styles.panelTitle}>Évolution des encaissements</h2>
            </div>
            <div className={styles.panelBody}>
              <div className={styles.simpleChart} style={{ height: '200px' }}>
                {[40, 60, 45, 75, 55, 90, 70].map((h, i) => (
                  <span
                    key={i}
                    className={`${styles.chartBar} ${styles.primary}`}
                    style={{ height: `${h}%` }}
                    aria-hidden="true"
                  ></span>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className={styles.span4}>
          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <h2 className={styles.panelTitle}>Récapitulatif</h2>
            </div>
            <div className={styles.panelBody}>
              {DEMO_FINANCE.map((item, i) => (
                <div key={i} className={styles.financeItem}>
                  <div className={styles.financeLabelWrap}>
                    <span className={styles.financeLabel}>{item.label}</span>
                    <span className={styles.financeValue}>{item.value}</span>
                  </div>
                  <span className={`${styles.financeChange} ${styles[item.change]}`}>
                    {item.changeLabel}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TeamView() {
  return (
    <div className={styles.contentWrap}>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleBlock}>
          <p className={styles.pageEyebrow}>ÉQUIPE · PERSONNEL</p>
          <h1 className={styles.pageTitle}>Membres de l’équipe</h1>
          <p className={styles.pageLead}>
            Gérez les enseignants, les administrateurs et le personnel de l’établissement.
          </p>
        </div>
        <div className={styles.pageActions}>
          <button className={styles.btnPrimary} onClick={() => {}}>
            <span aria-hidden="true">+</span> Inviter un membre
          </button>
        </div>
      </header>
      <div className={styles.grid12}>
        <div className={styles.span12}>
          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <h2 className={styles.panelTitle}>Personnel actif</h2>
            </div>
            <div className={styles.panelBody}>
              <div className={styles.tableWrap}>
                <table className={styles.dataTable} aria-label="Équipe">
                  <thead>
                    <tr>
                      <th>Nom</th>
                      <th>Rôle</th>
                      <th>Statut</th>
                      <th style={{ textAlign: 'right' }}>Dernière connexion</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      {
                        nom: 'Amara Diallo',
                        role: 'Directeur',
                        statut: 'Actif',
                        connexion: 'Aujourd’hui, 08:30',
                      },
                      {
                        nom: 'Fatoumata Bah',
                        role: 'Comptable',
                        statut: 'Actif',
                        connexion: 'Hier, 16:45',
                      },
                      {
                        nom: 'Moussa Camara',
                        role: 'Registrar',
                        statut: 'Actif',
                        connexion: '05/12/2026',
                      },
                      {
                        nom: 'Kadiatou Touré',
                        role: 'Enseignante',
                        statut: 'Actif',
                        connexion: 'Aujourd’hui, 09:00',
                      },
                    ].map((row, i) => (
                      <tr key={i}>
                        <td>{row.nom}</td>
                        <td>{row.role}</td>
                        <td>
                          <span className={`dataStatus ${row.statut === 'Actif' ? 'ok' : 'bad'}`}>
                            {row.statut}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>{row.connexion}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SettingsView() {
  return (
    <div className={styles.contentWrap}>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleBlock}>
          <p className={styles.pageEyebrow}>RÉGLAGES</p>
          <h1 className={styles.pageTitle}>Configuration de l’établissement</h1>
          <p className={styles.pageLead}>
            Adaptez les préférences, l’abonnement et les paramètres généraux.
          </p>
        </div>
        <div className={styles.pageActions}>
          <button className={styles.btnOutline} onClick={() => {}}>
            <span aria-hidden="true">💾</span> Enregistrer
          </button>
        </div>
      </header>
      <div className={styles.grid12}>
        <div className={styles.span6}>
          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <h2 className={styles.panelTitle}>Abonnement</h2>
            </div>
            <div className={styles.panelBody}>
              <div className={styles.statMini}>
                <div>
                  <span className={styles.statMiniLabel}>Forfait actuel</span>
                  <span className={styles.statMiniValue}>Université Premium</span>
                </div>
                <span className={styles.statMiniChange} style={{ color: 'var(--univia-success)' }}>
                  Actif jusqu’au 31/12/2027
                </span>
              </div>
              <div className={styles.statMini} style={{ marginTop: 12 }}>
                <div>
                  <span className={styles.statMiniLabel}>Étudiants inclus</span>
                  <span className={styles.statMiniValue}>2 000</span>
                </div>
                <span
                  className={styles.statMiniChange}
                  style={{ color: 'var(--univia-ink-muted)' }}
                >
                  1 248 utilisés
                </span>
              </div>
              <div style={{ marginTop: 20 }}>
                <button className={styles.btnOutline} onClick={() => {}} style={{ width: '100%' }}>
                  Gérer l’abonnement
                </button>
              </div>
            </div>
          </div>
        </div>
        <div className={styles.span6}>
          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <h2 className={styles.panelTitle}>Préférences</h2>
            </div>
            <div className={styles.panelBody}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <label
                  style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
                >
                  <input type="checkbox" defaultChecked />
                  <span style={{ flex: 1 }}>Notifications par e-mail</span>
                </label>
                <label
                  style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
                >
                  <input type="checkbox" defaultChecked />
                  <span style={{ flex: 1 }}>Alertes d’impayés</span>
                </label>
                <label
                  style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
                >
                  <input type="checkbox" />
                  <span style={{ flex: 1 }}>Digest hebdomadaire</span>
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Icônes de navigation
// ---------------------------------------------------------------------------

function NavIcon({ name }: { name: string }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: '0 0 24 24',
    fill: 'none' as const,
    stroke: 'currentColor' as const,
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  } as const;
  switch (name) {
    case 'home':
      return (
        <svg {...common}>
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
          <line x1="3" y1="9" x2="21" y2="9" />
          <line x1="9" y1="21" x2="9" y2="9" />
        </svg>
      );
    case 'students':
      return (
        <svg {...common}>
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
        </svg>
      );
    case 'teaching':
      return (
        <svg {...common}>
          <path d="M3 4.5A2.5 2.5 0 0 1 5.5 2H21v17H5.5A2.5 2.5 0 0 0 3 21.5z" />
          <path d="M3 4.5v17M7 6h10M7 10h8" />
        </svg>
      );
    case 'finance':
      return (
        <svg {...common}>
          <rect x="2" y="6" width="20" height="12" rx="2" ry="2" />
          <path d="M2 10h20M7 14h3m4 0h3" />
        </svg>
      );
    case 'team':
      return (
        <svg {...common}>
          <circle cx="9" cy="7" r="4" />
          <path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M18 8h4m-2-2v4" />
        </svg>
      );
    case 'settings':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.5.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.5-.9l-1.7.6-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.8l-1.4-1.1 1.4-2.4 1.7.6a8 8 0 0 1 1.5-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.5.9l1.7-.6 1.4 2.4-1.4 1.1a7 7 0 0 1 0 1.8Z" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="10" />
        </svg>
      );
  }
}

const NAV_ITEMS: { id: string; label: string; icon: string; badge?: number }[] = [
  { id: 'home', label: 'Accueil', icon: 'home' },
  { id: 'students', label: 'Étudiants', icon: 'students', badge: 12 },
  { id: 'teaching', label: 'Enseignement', icon: 'teaching', badge: 3 },
  { id: 'finance', label: 'Finances', icon: 'finance' },
  { id: 'team', label: 'Équipe', icon: 'team' },
  { id: 'settings', label: 'Réglages', icon: 'settings' },
];

// ---------------------------------------------------------------------------
// Composant
// ---------------------------------------------------------------------------

export default function DirectorDashboard() {
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [activeNav, setActiveNav] = useState('home');
  const [unreadCount, setUnreadCount] = useState(DEMO_NOTIFICATIONS_UNREAD);

  const markNotificationRead = () => {
    setUnreadCount(prev => Math.max(0, prev - 1));
  };

  return (
    <div className={styles.root} aria-label="Tableau de bord Directeur — UNIVIA (démonstration)">
      {/* Bannière démonstration (fixe, plein largeur) */}
      <div className={styles.demoBanner}>
        <span className={styles.demoMark}>DEMO</span>
        Données de démonstration &mdash; espace d&rsquo;&eacute;valuation UX/UI, non connect&eacute;
        &agrave; la production.
      </div>

      {/* ---------- Topbar ---------- */}
      <header className={styles.topbar}>
        <div className={styles.topbarLeft}>
          <a className={styles.topbarBrand} href="#" aria-label="Accueil UNIVIA">
            <span className={styles.topbarMark} aria-hidden="true">
              U
            </span>
            <div className={styles.topbarCopy}>
              <strong>UNIVIA</strong>
              <span>Gestion universitaire</span>
            </div>
          </a>
        </div>

        <div className={styles.topbarCenter}>
          <div className={styles.searchWrap}>
            <svg
              className={styles.searchIcon}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="10.8" cy="10.8" r="6.8" />
              <path d="m16 16 5 5" />
            </svg>
            <input
              className={styles.searchInput}
              type="search"
              placeholder="Rechercher un étudiant, une classe ou un paiement… (Ctrl+K)"
              aria-label="Recherche globale (Ctrl+K)"
            />
          </div>
          <select className={styles.periodSelect} aria-label="Période académique">
            <option>2026-2027 · Semestre 1</option>
            <option>2026-2027 · Semestre 2</option>
            <option>2025-2026 · Année complète</option>
          </select>
        </div>

        <div className={styles.topbarRight}>
          <button
            type="button"
            className={styles.notificationButton}
            aria-label={`Notifications (${unreadCount} non lues)`}
            aria-expanded={notificationsOpen}
            onClick={() => {
              setNotificationsOpen(open => !open);
              setProfileMenuOpen(false);
            }}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 7-3 9h18c0-2-3-2-3-9" />
              <path d="M10 21h4" />
            </svg>
            {unreadCount > 0 && <span className={styles.notificationBadge}>{unreadCount}</span>}
          </button>

          <button
            type="button"
            className={styles.profileTrigger}
            aria-haspopup="menu"
            aria-expanded={profileMenuOpen}
            onClick={() => setProfileMenuOpen(open => !open)}
          >
            <span className={styles.profileAvatar}>{DEMO_USER.initials}</span>
            <span className={styles.profileBody}>
              <span className={styles.profileName}>{DEMO_USER.name}</span>
              <span className={styles.profileRole}>{DEMO_USER.role}</span>
            </span>
            <span className={styles.profileChevron} aria-hidden="true">
              {profileMenuOpen ? '⌃' : '⌄'}
            </span>
          </button>
        </div>
      </header>

      {/* ---------- Menu profil (déroulant) ---------- */}
      {profileMenuOpen && (
        <div className={styles.profileMenu} role="menu" aria-label="Menu du profil">
          <div className={styles.profileMenuHeading}>
            <strong>{DEMO_USER.name}</strong>
            <span>{DEMO_USER.role}</span>
          </div>

          <div className={styles.profileMenuSection}>
            <span className={styles.profileMenuSectionLabel}>Compte</span>
            <button
              type="button"
              role="menuitem"
              className={styles.profileMenuItem}
              onClick={() => {
                setProfileMenuOpen(false);
              }}
            >
              <span className={styles.profileMenuIcon} aria-hidden="true">
                👤
              </span>
              <span>
                <strong className={styles.profileMenuItemTitle}>Mon profil</strong>
                <span className={styles.profileMenuItemMeta}>
                  Modifier vos informations personnelles
                </span>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className={styles.profileMenuItem}
              onClick={() => {
                setProfileMenuOpen(false);
              }}
            >
              <span className={styles.profileMenuIcon} aria-hidden="true">
                🔐
              </span>
              <span>
                <strong className={styles.profileMenuItemTitle}>Sécurité</strong>
                <span className={styles.profileMenuItemMeta}>Mot de passe et authentification</span>
              </span>
            </button>
          </div>

          <div className={styles.profileMenuSection}>
            <span className={styles.profileMenuSectionLabel}>Établissement</span>
            <button
              type="button"
              role="menuitem"
              className={styles.profileMenuItem}
              onClick={() => {
                setProfileMenuOpen(false);
              }}
            >
              <span className={styles.profileMenuIcon} aria-hidden="true">
                🏫
              </span>
              <span>
                <strong className={styles.profileMenuItemTitle}>Abonnement</strong>
                <span className={styles.profileMenuItemMeta}>
                  Forfait, facturation et paiements
                </span>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className={styles.profileMenuItem}
              onClick={() => {
                setProfileMenuOpen(false);
              }}
            >
              <span className={styles.profileMenuIcon} aria-hidden="true">
                ⚙
              </span>
              <span>
                <strong className={styles.profileMenuItemTitle}>Réglages</strong>
                <span className={styles.profileMenuItemMeta}>Préférences de l’établissement</span>
              </span>
            </button>
          </div>

          <div className={styles.profileMenuSection}>
            <span className={styles.profileMenuSectionLabel}>Assistance</span>
            <button
              type="button"
              role="menuitem"
              className={styles.profileMenuItem}
              onClick={() => {
                setProfileMenuOpen(false);
              }}
            >
              <span className={styles.profileMenuIcon} aria-hidden="true">
                💬
              </span>
              <span>
                <strong className={styles.profileMenuItemTitle}>Support</strong>
                <span className={styles.profileMenuItemMeta}>Aide et assistance technique</span>
              </span>
            </button>
          </div>

          <div className={styles.profileMenuDivider} />
          <button
            type="button"
            role="menuitem"
            className={`${styles.profileMenuItem} ${styles.profileMenuLogout}`}
            onClick={() => {
              setProfileMenuOpen(false);
            }}
          >
            <span className={styles.profileMenuIcon} aria-hidden="true">
              ↪
            </span>
            <span>
              <strong className={styles.profileMenuItemTitle}>Se déconnecter</strong>
              <span className={styles.profileMenuItemMeta}>Quitter cette session</span>
            </span>
          </button>
        </div>
      )}

      {/* ---------- Panneau notifications ---------- */}
      {notificationsOpen && (
        <div className={styles.dropdown} role="menu" aria-label="Notifications">
          <div className={styles.dropdownHeader}>
            <h2 className={styles.dropdownTitle}>Notifications</h2>
            <span className={styles.dropdownSubtitle}>
              {unreadCount} non lue{unreadCount > 1 ? 's' : ''}
            </span>
          </div>
          <div className={styles.dropdownBody}>
            {DEMO_NOTIFICATIONS.map(notif => (
              <button
                key={notif.id}
                type="button"
                role="menuitem"
                className={`${styles.dropdownItem} ${notif.unread ? styles.unread : ''}`}
                onClick={() => {
                  markNotificationRead();
                  setNotificationsOpen(false);
                }}
              >
                <span className={styles.dropdownItemIcon} aria-hidden="true">
                  {notif.icon}
                </span>
                <div className={styles.dropdownItemBody}>
                  <span className={styles.dropdownItemTitle}>{notif.title}</span>
                  <span className={styles.dropdownItemMeta}>{notif.body}</span>
                </div>
                <span className={styles.dropdownItemTime}>{notif.time}</span>
                {notif.unread && (
                  <span className={styles.dropdownMarkRead} aria-label="Marquer comme lu">
                    ●
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className={styles.dropdownFooter}>
            <button
              type="button"
              className={styles.btnOutline}
              onClick={() => {
                setUnreadCount(0);
                setNotificationsOpen(false);
              }}
              style={{ width: '100%', fontSize: '12px', padding: '6px 12px' }}
            >
              Tout marquer comme lu
            </button>
          </div>
        </div>
      )}

      {/* ---------- Shell : sidebar + contenu ---------- */}
      <div className={styles.shell}>
        {/* Sidebar persistante */}
        <aside className={styles.sidebar} aria-label="Navigation principale">
          <a className={styles.sidebarBrand} href="#" aria-label="Accueil UNIVIA">
            <span className={styles.sidebarBrandMark} aria-hidden="true">
              U
            </span>
            <div className={styles.sidebarBrandCopy}>
              <strong>UNIVIA</strong>
              <span>Direction</span>
            </div>
          </a>
          <div className={styles.sidebarSchool}>
            <strong>{DEMO_SCHOOL.name}</strong>
          </div>
          <nav className={styles.sidebarNav}>
            {NAV_ITEMS.map(item => {
              const active = activeNav === item.id;
              return (
                <a
                  key={item.id}
                  className={`${styles.navItem} ${active ? styles.active : ''}`}
                  href="#"
                  onClick={e => {
                    e.preventDefault();
                    setActiveNav(item.id);
                  }}
                  aria-current={active ? 'page' : undefined}
                >
                  <span className={styles.navIcon}>
                    <NavIcon name={item.icon} />
                  </span>
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span className={styles.navBadge}>{item.badge}</span>
                  )}
                </a>
              );
            })}
          </nav>
          <div className={styles.sidebarFoot}>
            <div className={styles.sidebarSession}>
              <span className={styles.sidebarSessionLabel}>SESSION ACTIVE</span>
              <span className={styles.sidebarSessionName}>{DEMO_USER.name}</span>
              <span className={styles.sidebarSessionRole}>{DEMO_USER.role}</span>
            </div>
          </div>
        </aside>

        {/* Contenu principal */}
        <div className={styles.main}>
          <div className={styles.contentWrap}>
            {activeNav === 'home' && (
              <>
                {/* Rangée 1 — En-tête de page */}
                <header className={styles.pageHeader}>
                  <div className={styles.pageTitleBlock}>
                    <p className={styles.pageEyebrow}>BIENVENUE, {DEMO_USER.name.toUpperCase()}</p>
                    <h1 className={styles.pageTitle}>Tableau de bord — Directeur</h1>
                    <p className={styles.pageLead}>
                      {DEMO_SCHOOL.name} <strong>·</strong> Année académique active{' '}
                      <strong>{DEMO_SCHOOL.academicYear}</strong>
                    </p>
                  </div>
                  <div className={styles.pageActions}>
                    <button className={styles.btnPrimary} onClick={() => {}}>
                      <span aria-hidden="true">📊</span> Rapport mensuel
                    </button>
                    <button className={styles.btnOutline} onClick={() => {}}>
                      <span aria-hidden="true">+</span> Nouvelle action
                    </button>
                  </div>
                </header>

                {/* Rangée 2 — KPI sur une seule rangée */}
                <div className={styles.kpiGrid}>
                  {DEMO_KPIS.map(kpi => (
                    <article key={kpi.id} className={styles.kpiCard}>
                      <span
                        className={styles.kpiIcon}
                        aria-hidden="true"
                        style={{ background: kpi.bg }}
                      >
                        {kpi.icon}
                      </span>
                      <div className={styles.kpiBody}>
                        <p className={styles.kpiLabel}>{kpi.label}</p>
                        <p className={styles.kpiValue}>{kpi.value}</p>
                        <div
                          className={`${styles.kpiTrend} ${styles[kpi.trend]}`}
                          aria-label={kpi.trendLabel}
                        >
                          <span className={styles.kpiTrendDot} aria-hidden="true"></span>
                          {kpi.trendLabel}
                        </div>
                        <p className={styles.kpiFooter}>{kpi.footer}</p>
                      </div>
                    </article>
                  ))}
                </div>

                {/* Rangée 3 — Pilotage opérationnel : Triage (8/12) + Finances (4/12) */}
                <div className={styles.grid12}>
                  <section className={styles.span8} aria-labelledby="triage-title">
                    <div className={styles.panel}>
                      <div className={styles.panelHeader}>
                        <h2 className={styles.panelTitle} id="triage-title">
                          À traiter maintenant
                        </h2>
                        <span className={styles.panelCount}>
                          {DEMO_TRIAGE.length} dossiers en attente
                        </span>
                      </div>
                      <div className={styles.panelBody}>
                        <div className={styles.triageList}>
                          {DEMO_TRIAGE.map(task => (
                            <a
                              key={task.id}
                              className={styles.triageRow}
                              href="#"
                              aria-label={`${task.problem} — ${task.action}`}
                            >
                              <span className={styles.triageIcon} aria-hidden="true">
                                {task.icon}
                              </span>
                              <div className={styles.triageBody}>
                                <span className={styles.triageType}>{task.type}</span>
                                <span className={styles.triageProblem}>{task.problem}</span>
                                <span className={styles.triageDetail}>{task.detail}</span>
                              </div>
                              <div className={styles.triageMeta}>
                                <span className={`${styles.triagePill} ${styles[task.priority]}`}>
                                  {task.priority}
                                </span>
                                <span className={styles.triageAction} aria-hidden="true">
                                  ›
                                </span>
                              </div>
                            </a>
                          ))}
                        </div>
                      </div>
                    </div>
                  </section>

                  <section className={styles.span4} aria-labelledby="finance-title">
                    <div className={styles.panel}>
                      <div className={styles.panelHeader}>
                        <h2 className={styles.panelTitle} id="finance-title">
                          Situation financière
                        </h2>
                      </div>
                      <div className={styles.panelBody}>
                        <div className={styles.financeMeta}>
                          {DEMO_FINANCE.map((item, i) => (
                            <div key={i} className={styles.financeItem}>
                              <div className={styles.financeLabelWrap}>
                                <span className={styles.financeLabel}>{item.label}</span>
                                <span className={styles.financeValue}>{item.value}</span>
                              </div>
                              <span className={`${styles.financeChange} ${styles[item.change]}`}>
                                {item.changeLabel}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </section>
                </div>

                {/* Rangée 4 — Analyse (6/12) + Activité récente (6/12) */}
                <div className={styles.grid12}>
                  <section className={styles.span6} aria-labelledby="evolution-title">
                    <div className={styles.panel}>
                      <div className={styles.panelHeader}>
                        <h2 className={styles.panelTitle} id="evolution-title">
                          Évolution financière
                        </h2>
                      </div>
                      <div className={styles.panelBody}>
                        <div className={styles.simpleChart} style={{ height: '140px' }}>
                          {[30, 55, 40, 70, 50, 85, 65].map((h, i) => (
                            <span
                              key={i}
                              className={`${styles.chartBar} ${i % 2 === 0 ? styles.primary : styles.money}`}
                              style={{ height: `${h}%` }}
                              aria-hidden="true"
                            ></span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </section>

                  <section className={styles.span6} aria-labelledby="activity-title">
                    <div className={styles.panel}>
                      <div className={styles.panelHeader}>
                        <h2 className={styles.panelTitle} id="activity-title">
                          Activité récente
                        </h2>
                      </div>
                      <div className={styles.panelBody}>
                        <div className={styles.triageList}>
                          {DEMO_ACTIVITY.map((event, i) => (
                            <div key={i} className={styles.triageRow}>
                              <span className={styles.triageIcon} aria-hidden="true">
                                {event.icon}
                              </span>
                              <div className={styles.triageBody}>
                                <span className={styles.triageProblem}>{event.action}</span>
                                <span className={styles.triageDetail}>{event.meta}</span>
                              </div>
                              <span className={styles.triageAction} aria-hidden="true">
                                {event.time}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </section>
                </div>

                {/* Rangée 5 — Données opérationnelles (12/12) */}
                <section className={styles.span12} aria-labelledby="operations-title">
                  <div className={styles.panel}>
                    <div className={styles.panelHeader}>
                      <h2 className={styles.panelTitle} id="operations-title">
                        Données opérationnelles
                      </h2>
                    </div>
                    <div className={styles.panelBody}>
                      <div className={styles.tableWrap}>
                        <table className={styles.dataTable} aria-label="Opérations récentes">
                          <thead>
                            <tr>
                              <th>Type</th>
                              <th>Nom</th>
                              <th>Filière</th>
                              <th>Statut</th>
                              <th>Date</th>
                              <th style={{ textAlign: 'right' }}>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {DEMO_OPERATIONS.map((row, i) => (
                              <tr key={i}>
                                <td>{row.type}</td>
                                <td>{row.nom}</td>
                                <td>{row.filière}</td>
                                <td>
                                  <span
                                    className={`dataStatus ${row.statut === 'Validée' ? 'ok' : row.statut === 'En attente' ? 'warn' : 'bad'}`}
                                  >
                                    {row.statut}
                                  </span>
                                </td>
                                <td>{row.date}</td>
                                <td style={{ textAlign: 'right' }}>
                                  <button
                                    className={styles.btnOutline}
                                    style={{
                                      minHeight: 'auto',
                                      padding: '4px 10px',
                                      fontSize: '11px',
                                    }}
                                    onClick={() => {}}
                                  >
                                    Voir
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </section>

                {/* Pied de page démo */}
                <p className={styles.demoFooter}>
                  <strong>Espace de démonstration isolé.</strong> Toutes les données affichées sont
                  des données de démonstration synthétiques. Aucun élément n&rsquo;est
                  connect&eacute; &agrave; la production ni ne modifie de donn&eacute;e
                  r&eacute;elle. Cette maquette sert &agrave; l&rsquo;&eacute;valuation UX/UI avant
                  int&eacute;gration d&eacute;finitive dans le dashboard directeur de UNIVIA.
                </p>
              </>
            )}
            {activeNav === 'students' && <StudentsView />}
            {activeNav === 'teaching' && <TeachingView />}
            {activeNav === 'finance' && <FinanceView />}
            {activeNav === 'team' && <TeamView />}
            {activeNav === 'settings' && <SettingsView />}
          </div>
        </div>
      </div>
    </div>
  );
}
