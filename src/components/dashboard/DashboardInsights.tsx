'use client';

import { useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import styles from './DashboardInsights.module.css';

type DashboardRole =
  | 'platform_admin'
  | 'school_admin'
  | 'registrar'
  | 'accountant'
  | 'attendance_agent';

type Point = { label: string; primary: number; secondary?: number };
type BreakdownItem = { label: string; value: number; note: string };
type ActionItem = { id: string; title: string; detail: string; priority: 'Haute' | 'Normale' };
type ActivityItem = { time: string; title: string; detail: string };

type RoleInsight = {
  title: string;
  description: string;
  chartTitle: string;
  chartDescription: string;
  primaryLabel: string;
  secondaryLabel?: string;
  suffix: string;
  weekly: Point[];
  monthly: Point[];
  breakdownTitle: string;
  breakdown: BreakdownItem[];
  actions: ActionItem[];
  activity: ActivityItem[];
};

const ROLE_INSIGHTS: Record<DashboardRole, RoleInsight> = {
  school_admin: {
    title: 'Lecture institutionnelle',
    description: 'Tendances de présence et répartition des effectifs par formation.',
    chartTitle: 'Taux de présence',
    chartDescription: 'Évolution synthétique sur les périodes de démonstration.',
    primaryLabel: 'Présence',
    suffix: '%',
    weekly: [
      { label: 'Lun', primary: 69 }, { label: 'Mar', primary: 72 },
      { label: 'Mer', primary: 74 }, { label: 'Jeu', primary: 71 },
      { label: 'Ven', primary: 77 }, { label: 'Sam', primary: 82 },
      { label: 'Dim', primary: 84 },
    ],
    monthly: [
      { label: 'Juil.', primary: 68 }, { label: 'Août', primary: 70 },
      { label: 'Sept.', primary: 73 }, { label: 'Oct.', primary: 76 },
      { label: 'Nov.', primary: 80 }, { label: 'Déc.', primary: 84 },
    ],
    breakdownTitle: 'Effectifs par formation',
    breakdown: [
      { label: 'Licence 1 Droit', value: 64, note: '64 étudiants' },
      { label: 'Licence 2 Gestion', value: 52, note: '52 étudiants' },
      { label: 'Licence 1 Gestion', value: 47, note: '47 étudiants' },
      { label: 'Master 1 Finance', value: 35, note: '35 étudiants' },
    ],
    actions: [
      { id: 'admin-calendar', title: 'Confirmer l’organisation de la prochaine période', detail: 'Gestion académique · calendrier', priority: 'Haute' },
      { id: 'admin-attendance', title: 'Examiner les alertes de présence', detail: 'Registre · 3 éléments signalés', priority: 'Haute' },
      { id: 'admin-access', title: 'Vérifier les demandes d’accès', detail: 'Équipe · 2 demandes de démonstration', priority: 'Normale' },
    ],
    activity: [
      { time: '10:42', title: 'Registre de présence consulté', detail: 'Vue générale · données de démonstration' },
      { time: '10:18', title: 'Organisation académique ouverte', detail: 'Formations et groupes' },
      { time: '09:56', title: 'Rapport hebdomadaire préparé', detail: 'Indicateurs institutionnels fictifs' },
    ],
  },
  registrar: {
    title: 'Traitement de la scolarité',
    description: 'Suivi du traitement des dossiers et des inscriptions.',
    chartTitle: 'Dossiers traités',
    chartDescription: 'Volume traité par période dans cet échantillon fictif.',
    primaryLabel: 'Dossiers',
    suffix: '',
    weekly: [
      { label: 'Lun', primary: 10 }, { label: 'Mar', primary: 14 },
      { label: 'Mer', primary: 12 }, { label: 'Jeu', primary: 16 },
      { label: 'Ven', primary: 18 }, { label: 'Sam', primary: 17 },
      { label: 'Dim', primary: 21 },
    ],
    monthly: [
      { label: 'Juil.', primary: 42 }, { label: 'Août', primary: 48 },
      { label: 'Sept.', primary: 51 }, { label: 'Oct.', primary: 56 },
      { label: 'Nov.', primary: 61 }, { label: 'Déc.', primary: 68 },
    ],
    breakdownTitle: 'État des dossiers',
    breakdown: [
      { label: 'Complets', value: 132, note: '132 dossiers' },
      { label: 'En cours', value: 42, note: '42 dossiers' },
      { label: 'Incomplets', value: 24, note: '24 dossiers' },
    ],
    actions: [
      { id: 'reg-docs', title: 'Compléter les dossiers incomplets', detail: '8 dossiers demandent une pièce', priority: 'Haute' },
      { id: 'reg-enrol', title: 'Contrôler les inscriptions', detail: '12 inscriptions à vérifier', priority: 'Haute' },
      { id: 'reg-records', title: 'Préparer les documents administratifs', detail: 'Attestations et listes de contrôle', priority: 'Normale' },
    ],
    activity: [
      { time: '10:37', title: 'Dossier étudiant consulté', detail: 'ETU-DEMO-031 · consultation simulée' },
      { time: '10:04', title: 'Liste des inscriptions filtrée', detail: 'Période académique de démonstration' },
      { time: '09:32', title: 'Groupe pédagogique vérifié', detail: 'Licence 1 Gestion' },
    ],
  },
  accountant: {
    title: 'Suivi financier opérationnel',
    description: 'Encaissements, validations manuelles et suivi des échéances.',
    chartTitle: 'Encaissements déclarés',
    chartDescription: 'Montants agrégés fictifs, en millions de GNF.',
    primaryLabel: 'Encaissé',
    secondaryLabel: 'En attente',
    suffix: ' M',
    weekly: [
      { label: 'Lun', primary: 5.4, secondary: 1.1 }, { label: 'Mar', primary: 6.2, secondary: 1.4 },
      { label: 'Mer', primary: 7.1, secondary: 0.9 }, { label: 'Jeu', primary: 6.4, secondary: 1.6 },
      { label: 'Ven', primary: 8.3, secondary: 1.2 }, { label: 'Sam', primary: 7.5, secondary: 1.3 },
      { label: 'Dim', primary: 7.6, secondary: 1.0 },
    ],
    monthly: [
      { label: 'Juil.', primary: 28, secondary: 8.4 }, { label: 'Août', primary: 32, secondary: 7.2 },
      { label: 'Sept.', primary: 35, secondary: 6.8 }, { label: 'Oct.', primary: 39, secondary: 6.1 },
      { label: 'Nov.', primary: 43, secondary: 5.2 }, { label: 'Déc.', primary: 48.5, secondary: 4.8 },
    ],
    breakdownTitle: 'État des règlements',
    breakdown: [
      { label: 'Validés', value: 184, note: '184 règlements' },
      { label: 'À vérifier', value: 12, note: '12 règlements' },
      { label: 'Rejetés', value: 3, note: '3 règlements' },
    ],
    actions: [
      { id: 'fin-validate', title: 'Vérifier les règlements déclarés', detail: '12 opérations attendent un contrôle manuel', priority: 'Haute' },
      { id: 'fin-receipts', title: 'Émettre les reçus des paiements validés', detail: 'PDF après validation comptable', priority: 'Normale' },
      { id: 'fin-overdue', title: 'Examiner les échéances dépassées', detail: '4 échéances à relancer · sans blocage automatique', priority: 'Normale' },
    ],
    activity: [
      { time: '10:29', title: 'Règlement déclaré reçu', detail: 'PAY-DEMO-043 · statut fictif' },
      { time: '10:12', title: 'Historique des encaissements consulté', detail: 'Période de démonstration' },
      { time: '09:48', title: 'Barème de frais consulté', detail: 'Grille fictive par formation' },
    ],
  },
  attendance_agent: {
    title: 'Suivi des opérations de pointage',
    description: 'Volume des scans et état de la file locale de synchronisation.',
    chartTitle: 'Scans enregistrés dans la démo',
    chartDescription: 'Répartition quotidienne des scans simulés.',
    primaryLabel: 'Scans',
    secondaryLabel: 'En attente',
    suffix: '',
    weekly: [
      { label: 'Lun', primary: 42, secondary: 2 }, { label: 'Mar', primary: 51, secondary: 3 },
      { label: 'Mer', primary: 56, secondary: 4 }, { label: 'Jeu', primary: 63, secondary: 2 },
      { label: 'Ven', primary: 72, secondary: 3 }, { label: 'Sam', primary: 78, secondary: 4 },
      { label: 'Dim', primary: 86, secondary: 4 },
    ],
    monthly: [
      { label: 'Juil.', primary: 220, secondary: 8 }, { label: 'Août', primary: 248, secondary: 11 },
      { label: 'Sept.', primary: 271, secondary: 9 }, { label: 'Oct.', primary: 294, secondary: 12 },
      { label: 'Nov.', primary: 318, secondary: 10 }, { label: 'Déc.', primary: 356, secondary: 14 },
    ],
    breakdownTitle: 'État de la file locale',
    breakdown: [
      { label: 'Confirmés dans la simulation', value: 82, note: '82 scans' },
      { label: 'En attente de synchronisation', value: 4, note: '4 scans' },
      { label: 'En erreur', value: 0, note: '0 scan' },
    ],
    actions: [
      { id: 'scan-sync', title: 'Examiner les pointages en attente', detail: '4 éléments dans la file locale simulée', priority: 'Haute' },
      { id: 'scan-review', title: 'Vérifier les scans signalés', detail: 'Contrôle des doublons et erreurs', priority: 'Normale' },
      { id: 'scan-context', title: 'Confirmer le contexte de séance', detail: 'Cours et salle autorisés', priority: 'Normale' },
    ],
    activity: [
      { time: '10:41', title: 'Scan de démonstration confirmé', detail: 'Comptabilité générale · 08:18' },
      { time: '10:26', title: 'File locale consultée', detail: '4 éléments en attente de synchronisation' },
      { time: '10:03', title: 'Contexte de pointage vérifié', detail: 'Séance de démonstration' },
    ],
  },
  platform_admin: {
    title: 'Supervision du service SaaS',
    description: 'Portefeuille d’établissements, abonnements et activité plateforme.',
    chartTitle: 'Établissements suivis',
    chartDescription: 'Évolution fictive du portefeuille dans la maquette.',
    primaryLabel: 'Établissements',
    suffix: '',
    weekly: [
      { label: 'Lun', primary: 18 }, { label: 'Mar', primary: 19 },
      { label: 'Mer', primary: 19 }, { label: 'Jeu', primary: 21 },
      { label: 'Ven', primary: 22 }, { label: 'Sam', primary: 23 },
      { label: 'Dim', primary: 24 },
    ],
    monthly: [
      { label: 'Juil.', primary: 13 }, { label: 'Août', primary: 15 },
      { label: 'Sept.', primary: 16 }, { label: 'Oct.', primary: 18 },
      { label: 'Nov.', primary: 21 }, { label: 'Déc.', primary: 24 },
    ],
    breakdownTitle: 'État des abonnements',
    breakdown: [
      { label: 'Actifs', value: 19, note: '19 établissements' },
      { label: 'Période de grâce', value: 3, note: '3 établissements' },
      { label: 'Suspendus', value: 2, note: '2 établissements' },
    ],
    actions: [
      { id: 'platform-grace', title: 'Examiner les abonnements en période de grâce', detail: '3 établissements dans la démo', priority: 'Haute' },
      { id: 'platform-activation', title: 'Vérifier les activations de comptes', detail: '2 activations à contrôler', priority: 'Normale' },
      { id: 'platform-support', title: 'Traiter le ticket support prioritaire', detail: '1 ticket synthétique en attente', priority: 'Normale' },
    ],
    activity: [
      { time: '10:35', title: 'Fiche établissement consultée', detail: 'Université de démonstration' },
      { time: '10:11', title: 'Catalogue des forfaits consulté', detail: 'Offres fictives, aucun paiement' },
      { time: '09:44', title: 'Journal plateforme ouvert', detail: 'Événements synthétiques' },
    ],
  },
};

function LineChart({ points, primaryLabel, secondaryLabel, suffix }: {
  points: Point[];
  primaryLabel: string;
  secondaryLabel?: string;
  suffix: string;
}) {
  const [selectedIndex, setSelectedIndex] = useState(Math.max(0, points.length - 1));
  const left = 48;
  const top = 18;
  const width = 620;
  const height = 224;
  const bottom = 30;
  const graphHeight = height - top - bottom;
  const graphWidth = width - left - 12;
  const allValues = points.flatMap((point) =>
    secondaryLabel && point.secondary !== undefined
      ? [point.primary, point.secondary]
      : [point.primary],
  );
  const rawMax = Math.max(1, ...allValues);
  const roughStep = rawMax / 4;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const normalizedStep = roughStep / magnitude;
  const stepFactor = normalizedStep <= 1 ? 1 : normalizedStep <= 2 ? 2 : normalizedStep <= 2.5 ? 2.5 : normalizedStep <= 5 ? 5 : 10;
  const max = stepFactor * magnitude * 4;
  const selectedPoint = points[Math.min(selectedIndex, points.length - 1)] ?? points[0];
  const coordinates = (key: 'primary' | 'secondary') => points.map((point, index) => ({
    x: left + (graphWidth * index) / Math.max(points.length - 1, 1),
    y: top + graphHeight - ((point[key] ?? 0) / max) * graphHeight,
  }));
  const primaryPoints = coordinates('primary');
  const secondaryPoints = secondaryLabel ? coordinates('secondary') : [];
  const selectedCoordinate = primaryPoints[Math.min(selectedIndex, primaryPoints.length - 1)];
  const pathFor = (valuesToDraw: { x: number; y: number }[]) => valuesToDraw
    .map((point, index) => (index === 0 ? 'M ' : 'L ') + point.x.toFixed(1) + ' ' + point.y.toFixed(1))
    .join(' ');
  const areaPath = pathFor(primaryPoints) + ' L ' +
    primaryPoints[primaryPoints.length - 1].x.toFixed(1) + ' ' + (top + graphHeight) +
    ' L ' + primaryPoints[0].x.toFixed(1) + ' ' + (top + graphHeight) + ' Z';
  const selectByKeyboard = (event: ReactKeyboardEvent<SVGCircleElement>, index: number) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const next = event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? points.length - 1
          : Math.max(0, Math.min(points.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1)));
      setSelectedIndex(next);
      document.getElementById('dashboard-chart-point-' + next)?.focus();
    }
  };

  return (
    <div className={styles.chartWrap}>
      <svg
        className={styles.lineChart}
        viewBox="0 0 620 224"
        role="group"
        aria-label={'Graphique interactif : ' + primaryLabel + (secondaryLabel ? ' et ' + secondaryLabel : '')}
      >
        {[0, 1, 2, 3, 4].map((tick) => {
          const ratio = tick / 4;
          const y = top + graphHeight * ratio;
          const value = max * (1 - ratio);
          return (
            <g key={tick}>
              <line x1={left} x2={width - 12} y1={y} y2={y} className={styles.chartGridLine} />
              <text x={left - 8} y={y + 3} textAnchor="end" className={styles.chartAxisValue}>{value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}{suffix}</text>
            </g>
          );
        })}
        <path d={areaPath} className={styles.chartArea} />
        <line
          x1={0}
          x2={0}
          y1={top}
          y2={top + graphHeight}
          style={{ transform: `translateX(${selectedCoordinate.x}px)` }}
          className={styles.chartGuide}
        />
        <path d={pathFor(primaryPoints)} pathLength={1000} className={styles.chartLine} />
        {secondaryLabel && <path d={pathFor(secondaryPoints)} pathLength={1000} className={styles.chartCompareLine} />}
        {primaryPoints.map((point, index) => (
          <g key={'primary-' + index}>
            <circle
              cx={point.x}
              cy={point.y}
              r="14"
              className={styles.chartHitArea}
              tabIndex={0}
              role="button"
              id={'dashboard-chart-point-' + index}
              aria-pressed={selectedIndex === index}
              aria-keyshortcuts="ArrowLeft ArrowRight Home End"
              aria-label={points[index].label + ' : ' + primaryLabel + ' ' + points[index].primary + suffix}
              onFocus={() => setSelectedIndex(index)}
              onClick={() => setSelectedIndex(index)}
              onKeyDown={(event) => selectByKeyboard(event, index)}
            />
            <circle
              cx={point.x}
              cy={point.y}
              r="5"
              className={selectedIndex === index ? styles.chartPointSelected : styles.chartPoint}
              style={{ animationDelay: (index * 55) + 'ms' }}
              pointerEvents="none"
            />
          </g>
        ))}
        {secondaryLabel && secondaryPoints.map((point, index) => (
          <circle
            key={'secondary-' + index}
            cx={point.x}
            cy={point.y}
            r="3.5"
            className={styles.chartComparePoint}
            style={{ animationDelay: (index * 55 + 120) + 'ms' }}
          />
        ))}
      </svg>
      <div className={styles.chartAxisLabels}>
        {points.map((point) => <span key={point.label}>{point.label}</span>)}
      </div>
      <div key={selectedIndex} className={styles.selectedMetric} aria-live="polite">
        <strong>{selectedPoint.label}</strong>
        <span>{primaryLabel} : {selectedPoint.primary.toLocaleString('fr-FR')}{suffix}</span>
        {secondaryLabel && selectedPoint.secondary !== undefined && (
          <span>{secondaryLabel} : {selectedPoint.secondary.toLocaleString('fr-FR')}{suffix}</span>
        )}
      </div>
      <div className={styles.chartLegend}>
        <span><i className={styles.legendPrimary} />{primaryLabel}</span>
        {secondaryLabel && <span><i className={styles.legendSecondary} />{secondaryLabel}</span>}
        <strong>{points[points.length - 1].primary.toLocaleString('fr-FR') + suffix}</strong>
      </div>
    </div>
  );
}

function Breakdown({ title, items }: { title: string; items: BreakdownItem[] }) {
  const max = Math.max(1, ...items.map((item) => item.value));
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeading}>
        <div>
          <h3>{title}</h3>
          <p>Répartition synthétique · données fictives</p>
        </div>
      </div>
      <div className={styles.breakdownList}>
        {items.map((item) => (
          <div className={styles.breakdownItem} key={item.label}>
            <div className={styles.breakdownLabel}>
              <span>{item.label}</span>
              <strong>{item.note}</strong>
            </div>
            <div className={styles.breakdownTrack}>
              <span className={styles.breakdownFill} style={{ width: ((item.value / max) * 100) + '%' }} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function DashboardInsights({ role }: { role: DashboardRole }) {
  const insight = ROLE_INSIGHTS[role];
  const [period, setPeriod] = useState<'7 jours' | '6 mois'>('7 jours');
  const [completedActions, setCompletedActions] = useState<string[]>([]);
  const points = period === '7 jours' ? insight.weekly : insight.monthly;
  const completedCount = insight.actions.filter((action) => completedActions.includes(action.id)).length;

  const toggleAction = (id: string) => {
    setCompletedActions((current) => current.includes(id)
      ? current.filter((entry) => entry !== id)
      : [...current, id]);
  };

  return (
    <section className={styles.insights} aria-label={'Analyses et actions : ' + insight.title}>
      <div className={styles.insightsHeading}>
        <div>
          <p className={styles.eyebrow}>ANALYSE & ACTIONS</p>
          <h2>{insight.title}</h2>
          <p>{insight.description}</p>
        </div>
        <div className={styles.periodControl} role="group" aria-label="Période des graphiques">
          <button type="button" className={period === '7 jours' ? styles.periodActive : ''} aria-pressed={period === '7 jours'} onClick={() => setPeriod('7 jours')}>7 jours</button>
          <button type="button" className={period === '6 mois' ? styles.periodActive : ''} aria-pressed={period === '6 mois'} onClick={() => setPeriod('6 mois')}>6 mois</button>
        </div>
      </div>

      <div className={styles.insightGrid}>
        <section className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <h3>{insight.chartTitle}</h3>
              <p>{insight.chartDescription}</p>
            </div>
            <span className={styles.demoTag}>DÉMO</span>
          </div>
          <LineChart key={period} points={points} primaryLabel={insight.primaryLabel} secondaryLabel={insight.secondaryLabel} suffix={insight.suffix} />
        </section>

        <section className={styles.panel + ' ' + styles.actionPanel}>
          <div className={styles.panelHeading}>
            <div>
              <h3>Priorités du moment</h3>
              <p>{completedCount} sur {insight.actions.length} traitées dans cette session</p>
            </div>
            <span className={styles.actionCount}>{insight.actions.length - completedCount}</span>
          </div>
          <div className={styles.actionList}>
            {insight.actions.map((action) => {
              const completed = completedActions.includes(action.id);
              return (
                <article className={styles.actionItem + (completed ? ' ' + styles.actionItemCompleted : '')} key={action.id}>
                  <div className={styles.actionTopline}>
                    <span className={action.priority === 'Haute' ? styles.priorityHigh : styles.priorityNormal}>{action.priority}</span>
                    {completed && <span key="completed" className={styles.completedLabel}>Traité</span>}
                  </div>
                  <h4>{action.title}</h4>
                  <p>{action.detail}</p>
                  <button type="button" className={styles.actionButton} aria-pressed={completed} onClick={() => toggleAction(action.id)}>
                    {completed ? 'Annuler le marquage' : 'Marquer comme traité'}
                  </button>
                </article>
              );
            })}
          </div>
          <p className={styles.simulationNote}>Simulation locale : aucun dossier ni paiement réel n’est modifié.</p>
        </section>
      </div>

      <div className={styles.lowerGrid}>
        <Breakdown title={insight.breakdownTitle} items={insight.breakdown} />
        <section className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <h3>Activité récente</h3>
              <p>Historique synthétique du profil actif</p>
            </div>
            <span className={styles.demoTag}>LOCAL</span>
          </div>
          <ol className={styles.activityList}>
            {insight.activity.map((item) => (
              <li key={item.time + item.title}>
                <time>{item.time}</time>
                <div>
                  <strong>{item.title}</strong>
                  <p>{item.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </section>
  );
}
