'use client';

import styles from './DashboardSectionCharts.module.css';

type Role =
  | 'platform_admin'
  | 'school_admin'
  | 'registrar'
  | 'accountant'
  | 'attendance_agent';

type Section =
  | 'absences'
  | 'academic'
  | 'students-qr'
  | 'school-life'
  | 'accounting'
  | 'team'
  | 'reports'
  | 'exams'
  | 'scanner'
  | 'subscription'
  | 'platform-schools'
  | 'platform-accounts'
  | 'platform-subscriptions'
  | 'platform-activity'
  | 'overview'
  | 'profile'
  | 'settings'
  | 'notifications';

type BarDatum = { label: string; value: number; secondary?: number; note?: string };
type ChartPanel = {
  title: string;
  description: string;
  series: { label: string; tone: 'navy' | 'green' | 'amber' | 'red' }[];
  data: BarDatum[];
  suffix?: string;
  maxValue?: number;
};
type SectionProfile = {
  eyebrow: string;
  title: string;
  description: string;
  panels: ChartPanel[];
};

const single = (title: string, description: string, data: BarDatum[], suffix = '', tone: ChartPanel['series'][number]['tone'] = 'navy', maxValue?: number): ChartPanel => ({
  title,
  description,
  data,
  suffix,
  maxValue,
  series: [{ label: 'Volume', tone }],
});

const dual = (title: string, description: string, firstLabel: string, secondLabel: string, data: BarDatum[], suffix = ''): ChartPanel => ({
  title,
  description,
  data,
  suffix,
  series: [{ label: firstLabel, tone: 'navy' }, { label: secondLabel, tone: 'amber' }],
});

function getProfile(role: Role, section: Section): SectionProfile | null {
  if (section === 'absences' && role !== 'accountant' && role !== 'platform_admin') {
    return {
      eyebrow: 'SUIVI DES PRÉSENCES',
      title: 'Lecture des absences',
      description: 'Repérez les classes à examiner et la composition des absences dans cette simulation.',
      panels: [
        single('Absences par formation', 'Nombre d’absences relevées dans l’échantillon.', [
          { label: 'L1 Gestion', value: 6, note: '6' },
          { label: 'L2 Gestion', value: 5, note: '5' },
          { label: 'L1 Droit', value: 3, note: '3' },
          { label: 'M1 Finance', value: 2, note: '2' },
        ], '', 'red'),
        single('État des justificatifs', 'Répartition des dossiers à examiner.', [
          { label: 'À justifier', value: 7, note: '7' },
          { label: 'En attente', value: 5, note: '5' },
          { label: 'Justifiées', value: 4, note: '4' },
        ], '', 'amber'),
      ],
    };
  }

  if (section === 'academic' && (role === 'school_admin' || role === 'registrar')) {
    return {
      eyebrow: 'ORGANISATION ACADÉMIQUE',
      title: 'Effectifs et charge de cours',
      description: 'Comparez les effectifs des formations et le nombre de cours organisés.',
      panels: [
        single('Effectifs par classe', 'Étudiants présents dans les quatre classes de démonstration.', [
          { label: 'L1 Droit', value: 64, note: '64 étudiants' },
          { label: 'L2 Gestion', value: 52, note: '52 étudiants' },
          { label: 'L1 Gestion', value: 47, note: '47 étudiants' },
          { label: 'M1 Finance', value: 35, note: '35 étudiants' },
        ], '', 'navy'),
        single('Cours organisés', 'Cours rattachés à chaque classe dans l’exemple.', [
          { label: 'L1 Droit', value: 8, note: '8 cours' },
          { label: 'L2 Gestion', value: 7, note: '7 cours' },
          { label: 'L1 Gestion', value: 6, note: '6 cours' },
          { label: 'M1 Finance', value: 5, note: '5 cours' },
        ], '', 'green'),
      ],
    };
  }

  if (section === 'students-qr' && (role === 'school_admin' || role === 'registrar')) {
    return {
      eyebrow: 'DOSSIERS ET CARTES',
      title: 'État du registre élèves',
      description: 'Visualisez séparément le suivi des dossiers et la préparation des cartes QR.',
      panels: [
        single('Dossiers élèves', 'Statuts visibles dans l’échantillon de six dossiers.', [
          { label: 'Inscrits', value: 5, note: '5 dossiers' },
          { label: 'À compléter', value: 1, note: '1 dossier' },
        ], '', 'green'),
        single('Préparation des cartes QR', 'Cartes de démonstration — aucun QR réel n’est généré.', [
          { label: 'Émises', value: 3, note: '3 cartes' },
          { label: 'À imprimer', value: 1, note: '1 carte' },
        ], '', 'amber'),
      ],
    };
  }

  if (section === 'school-life' && role === 'accountant') {
    return {
      eyebrow: 'SUIVI FINANCIER',
      title: 'Règlements et encaissements',
      description: 'Les montants et statuts de cette vue sont fictifs et réservés au profil Comptabilité.',
      panels: [
        single('Encaissements par canal', 'Montants déclarés en millions de GNF.', [
          { label: 'Virement', value: 2.4, note: '2,4 M GNF' },
          { label: 'Espèces', value: 1.2, note: '1,2 M GNF' },
          { label: 'Mobile money', value: 3.1, note: '3,1 M GNF' },
        ], ' M GNF', 'green'),
        single('Contrôle des règlements', 'Répartition du statut de validation.', [
          { label: 'Confirmés', value: 184, note: '184' },
          { label: 'À valider', value: 12, note: '12' },
          { label: 'Signalés', value: 3, note: '3' },
        ], '', 'amber'),
      ],
    };
  }

  if (section === 'school-life' && (role === 'school_admin' || role === 'registrar')) {
    return {
      eyebrow: 'SUIVI DE SCOLARITÉ',
      title: 'Avancement des dossiers',
      description: 'Indicateurs de complétude administrative, sans détails financiers.',
      panels: [
        single('Dossiers par état', 'Répartition administrative de l’échantillon.', [
          { label: 'Complets', value: 132, note: '132' },
          { label: 'En cours', value: 42, note: '42' },
          { label: 'Incomplets', value: 24, note: '24' },
        ], '', 'green'),
        single('Inscription à finaliser', 'Volume d’éléments nécessitant une vérification.', [
          { label: 'À contrôler', value: 14, note: '14' },
          { label: 'Pièce manquante', value: 8, note: '8' },
          { label: 'À confirmer', value: 6, note: '6' },
        ], '', 'amber'),
      ],
    };
  }

  if (section === 'accounting' && role === 'accountant') {
    return {
      eyebrow: 'COMPTABILITÉ',
      title: 'Évolution des flux financiers',
      description: 'Comparaison synthétique des recettes et dépenses simulées, en millions de GNF.',
      panels: [
        dual('Recettes et dépenses', 'Comparaison mensuelle des flux déclarés.', 'Recettes', 'Dépenses', [
          { label: 'Juil.', value: 28, secondary: 17, note: '28 / 17 M' },
          { label: 'Août', value: 32, secondary: 19, note: '32 / 19 M' },
          { label: 'Sept.', value: 35, secondary: 22, note: '35 / 22 M' },
          { label: 'Oct.', value: 39, secondary: 25, note: '39 / 25 M' },
          { label: 'Nov.', value: 43, secondary: 27, note: '43 / 27 M' },
          { label: 'Déc.', value: 48.5, secondary: 30, note: '48,5 / 30 M' },
        ], ' M GNF'),
        single('Règlements par statut', 'Contrôles comptables à effectuer.', [
          { label: 'Confirmés', value: 184, note: '184' },
          { label: 'À valider', value: 12, note: '12' },
          { label: 'Signalés', value: 3, note: '3' },
        ], '', 'amber'),
      ],
    };
  }

  if (section === 'team' && role === 'school_admin') {
    return {
      eyebrow: 'ÉQUIPE ET ACCÈS',
      title: 'Répartition des comptes',
      description: 'Vue synthétique des comptes de démonstration par fonction.',
      panels: [
        single('Membres par fonction', 'Répartition illustrative des comptes de l’établissement.', [
          { label: 'Enseignants', value: 18, note: '18' },
          { label: 'Scolarité', value: 6, note: '6' },
          { label: 'Comptabilité', value: 3, note: '3' },
          { label: 'Pointage', value: 4, note: '4' },
          { label: 'Administration', value: 2, note: '2' },
        ], '', 'navy'),
        single('État des accès', 'Comptes actifs et invitations en attente.', [
          { label: 'Actifs', value: 31, note: '31' },
          { label: 'Invitations', value: 2, note: '2' },
        ], '', 'green'),
      ],
    };
  }

  if (section === 'reports') {
    const title = role === 'accountant'
      ? 'Synthèse des flux comptables'
      : role === 'attendance_agent'
        ? 'Synthèse du pointage'
        : role === 'registrar'
          ? 'Synthèse de la scolarité'
          : 'Indicateurs institutionnels';
    return {
      eyebrow: 'RAPPORTS ET ANALYSES',
      title,
      description: 'Comparaisons synthétiques pour préparer la consultation des rapports.',
      panels: role === 'accountant'
        ? [
            dual('Flux mensuels', 'Recettes et dépenses simulées, en millions de GNF.', 'Recettes', 'Dépenses', [
              { label: 'Juil.', value: 28, secondary: 17, note: '28 / 17 M' }, { label: 'Août', value: 32, secondary: 19, note: '32 / 19 M' },
              { label: 'Sept.', value: 35, secondary: 22, note: '35 / 22 M' }, { label: 'Oct.', value: 39, secondary: 25, note: '39 / 25 M' },
              { label: 'Nov.', value: 43, secondary: 27, note: '43 / 27 M' }, { label: 'Déc.', value: 48.5, secondary: 30, note: '48,5 / 30 M' },
            ], ' M GNF'),
            single('Règlements traités', 'Dossiers par état comptable.', [{ label: 'Confirmés', value: 184 }, { label: 'À valider', value: 12 }, { label: 'Signalés', value: 3 }], '', 'green'),
          ]
        : role === 'attendance_agent'
          ? [
              single('Scans par journée', 'Échantillon de scans par jour.', [{ label: 'Lun', value: 42 }, { label: 'Mar', value: 51 }, { label: 'Mer', value: 56 }, { label: 'Jeu', value: 63 }, { label: 'Ven', value: 72 }, { label: 'Sam', value: 78 }, { label: 'Dim', value: 86 }], '', 'navy'),
              single('État de synchronisation', 'File locale simulée.', [{ label: 'Confirmés', value: 82 }, { label: 'En attente', value: 4 }, { label: 'En erreur', value: 0 }], '', 'amber'),
            ]
          : role === 'registrar'
            ? [
                single('Dossiers traités', 'Volume par mois dans cet échantillon.', [{ label: 'Juil.', value: 42 }, { label: 'Août', value: 48 }, { label: 'Sept.', value: 51 }, { label: 'Oct.', value: 56 }, { label: 'Nov.', value: 61 }, { label: 'Déc.', value: 68 }], '', 'navy'),
                single('État des dossiers', 'Répartition des dossiers administratifs.', [{ label: 'Complets', value: 132 }, { label: 'En cours', value: 42 }, { label: 'Incomplets', value: 24 }], '', 'green'),
              ]
            : [
                single('Présence par classe', 'Effectif présent dans le registre de démonstration.', [{ label: 'L1 Droit', value: 58 }, { label: 'L2 Gestion', value: 44 }, { label: 'L1 Gestion', value: 39 }, { label: 'M1 Finance', value: 0 }], '', 'green'),
                single('Scans par journée', 'Volume de scans dans la simulation.', [{ label: 'Lun', value: 42 }, { label: 'Mar', value: 51 }, { label: 'Mer', value: 56 }, { label: 'Jeu', value: 63 }, { label: 'Ven', value: 72 }, { label: 'Sam', value: 78 }, { label: 'Dim', value: 86 }], '', 'navy'),
              ],
    };
  }

  if (section === 'exams' && role === 'registrar') {
    return {
      eyebrow: 'ÉVALUATIONS',
      title: 'Avancement des évaluations',
      description: 'Progression illustrative de la saisie et de la validation des résultats.',
      panels: [
        single('État des évaluations', 'Éléments répartis par étape.', [
          { label: 'Notes saisies', value: 28, note: '28' },
          { label: 'À corriger', value: 9, note: '9' },
          { label: 'Délibération', value: 3, note: '3' },
        ], '', 'amber'),
        single('Évaluations par formation', 'Nombre d’évaluations programmées.', [
          { label: 'L1 Gestion', value: 8 },
          { label: 'L2 Gestion', value: 7 },
          { label: 'L1 Droit', value: 6 },
          { label: 'M1 Finance', value: 4 },
        ], '', 'navy'),
      ],
    };
  }

  if (section === 'scanner' && role === 'attendance_agent') {
    return {
      eyebrow: 'OPÉRATIONS DE POINTAGE',
      title: 'Activité du scanner',
      description: 'Suivi du volume de scans et de la file locale ; aucun pointage réel n’est envoyé.',
      panels: [
        single('Scans par période', 'Nombre de scans simulés pendant la journée.', [
          { label: '08 h', value: 18 }, { label: '09 h', value: 22 }, { label: '10 h', value: 16 },
          { label: '11 h', value: 14 }, { label: '12 h', value: 8 }, { label: '13 h', value: 8 },
        ], '', 'navy'),
        single('File de synchronisation', 'État des éléments simulés.', [
          { label: 'Confirmés', value: 82, note: '82' },
          { label: 'En attente', value: 4, note: '4' },
          { label: 'En erreur', value: 0, note: '0' },
        ], '', 'amber'),
      ],
    };
  }

  if (section === 'platform-schools' && role === 'platform_admin') {
    return {
      eyebrow: 'PORTEFEUILLE SAAS',
      title: 'État des établissements',
      description: 'Indicateurs agrégés de la plateforme, sans accès aux dossiers métier des écoles.',
      panels: [
        single('Établissements par offre', 'Répartition du portefeuille fictif.', [
          { label: 'Professionnel', value: 11 }, { label: 'Essentiel', value: 8 }, { label: 'Établissement+', value: 5 },
        ], '', 'navy'),
        single('État du portefeuille', 'Établissements selon leur statut.', [
          { label: 'Actifs', value: 19 }, { label: 'En période de grâce', value: 3 }, { label: 'Suspendus', value: 2 },
        ], '', 'green'),
      ],
    };
  }

  if (section === 'platform-accounts' && role === 'platform_admin') {
    return {
      eyebrow: 'COMPTES PLATEFORME',
      title: 'Répartition des accès',
      description: 'Comptes du service SaaS — sans accès implicite aux comptes scolaires.',
      panels: [
        single('Comptes par fonction', 'Comptes de support et d’administration fictifs.', [
          { label: 'Super Admin', value: 2 }, { label: 'Support', value: 3 }, { label: 'Opérations', value: 1 },
        ], '', 'navy'),
        single('Activité récente', 'Actions de compte enregistrées dans la simulation.', [
          { label: 'Connexions', value: 18 }, { label: 'Invitations', value: 4 }, { label: 'Accès révoqués', value: 1 },
        ], '', 'amber'),
      ],
    };
  }

  if (section === 'platform-subscriptions' && role === 'platform_admin') {
    return {
      eyebrow: 'ABONNEMENTS SAAS',
      title: 'Adoption des offres',
      description: 'Tendance fictive des abonnements et état du portefeuille commercial.',
      panels: [
        single('Abonnements par offre', 'Établissements associés à chaque offre.', [
          { label: 'Professionnel', value: 11 }, { label: 'Essentiel', value: 8 }, { label: 'Établissement+', value: 5 },
        ], '', 'navy'),
        single('État de facturation', 'État synthétique des abonnements de démonstration.', [
          { label: 'Actifs', value: 19 }, { label: 'En période de grâce', value: 3 }, { label: 'À examiner', value: 2 },
        ], '', 'amber'),
      ],
    };
  }

  if (section === 'platform-activity' && role === 'platform_admin') {
    return {
      eyebrow: 'AUDIT PLATEFORME',
      title: 'Volume d’activité',
      description: 'Répartition synthétique des événements du journal fictif.',
      panels: [
        single('Événements par catégorie', 'Actions visibles dans la démonstration.', [
          { label: 'Établissements', value: 8 }, { label: 'Abonnements', value: 6 },
          { label: 'Comptes', value: 5 }, { label: 'Support', value: 3 },
        ], '', 'navy'),
        single('Résultat des actions', 'Événements par résultat.', [
          { label: 'Réussies', value: 18 }, { label: 'En attente', value: 3 }, { label: 'Échec', value: 1 },
        ], '', 'green'),
      ],
    };
  }

  if (section === 'subscription') {
    return {
      eyebrow: 'CAPACITÉ DU FORFAIT',
      title: 'Modules et quotas',
      description: 'Indicateurs de consommation fictifs ; le rôle et l’abonnement restent deux contrôles distincts.',
      panels: [
        single('Consommation des quotas', 'Valeurs illustratives du forfait de démonstration.', [
          { label: 'Utilisateurs', value: 32, note: '8 / 25 · 32 %' },
          { label: 'Élèves', value: 8, note: '198 / 2 500 · 8 %' },
          { label: 'Stockage', value: 6, note: '1,2 / 20 Go · 6 %' },
        ], '', 'navy', 100),
        single('Modules du forfait', 'Modules visibles dans l’offre sélectionnée.', [
          { label: 'Académique', value: 1 }, { label: 'Présences', value: 1 }, { label: 'Scolarité', value: 1 },
          { label: 'Équipe', value: 1 }, { label: 'Rapports', value: 1 },
        ], '', 'green'),
      ],
    };
  }

  return null;
}

function BarPanel({ panel, index }: { panel: ChartPanel; index: number }) {
  const max = panel.maxValue ?? Math.max(1, ...panel.data.flatMap((item) =>
    item.secondary === undefined ? [item.value] : [item.value, item.secondary],
  ));

  return (
    <section className={styles.panel} aria-labelledby={'section-chart-' + index}>
      <header className={styles.panelHeader}>
        <div>
          <h3 id={'section-chart-' + index}>{panel.title}</h3>
          <p>{panel.description}</p>
        </div>
        <span className={styles.chartMark}>DÉMO</span>
      </header>
      <div className={styles.barList}>
        {panel.data.map((item, itemIndex) => (
          <div className={styles.barItem} key={item.label}>
            <div className={styles.barLabelRow}>
              <span>{item.label}</span>
              <strong>{item.note ?? (item.value.toLocaleString('fr-FR') + panel.suffix)}</strong>
            </div>
            <div
              className={styles.barTrack}
              role="progressbar"
              aria-label={panel.series[0].label + ' — ' + item.label}
              aria-valuemin={0}
              aria-valuemax={max}
              aria-valuenow={item.value}
              aria-valuetext={item.value.toLocaleString('fr-FR') + panel.suffix}
            >
              <span
                className={styles.barFill + ' ' + styles['tone' + panel.series[0].tone[0].toUpperCase() + panel.series[0].tone.slice(1)]}
                style={{ width: Math.max(item.value > 0 ? 2 : 0, (item.value / max) * 100) + '%', animationDelay: (itemIndex * 55) + 'ms' }}
              />
            </div>
            {item.secondary !== undefined && (
              <div
                className={styles.barTrack + ' ' + styles.barTrackCompare}
                role="progressbar"
                aria-label={panel.series[1].label + ' — ' + item.label}
                aria-valuemin={0}
                aria-valuemax={max}
                aria-valuenow={item.secondary}
                aria-valuetext={item.secondary.toLocaleString('fr-FR') + panel.suffix}
              >
                <span
                  className={styles.barCompareFill}
                  style={{ width: Math.max(item.secondary > 0 ? 2 : 0, (item.secondary / max) * 100) + '%', animationDelay: (itemIndex * 55 + 55) + 'ms' }}
                />
              </div>
            )}
            {item.secondary !== undefined && (
              <div className={styles.barPairValues}>
                <span><i className={styles.legendNavy} />{panel.series[0].label} : {item.value.toLocaleString('fr-FR')}{panel.suffix}</span>
                <span><i className={styles.legendAmber} />{panel.series[1].label} : {item.secondary.toLocaleString('fr-FR')}{panel.suffix}</span>
              </div>
            )}
          </div>
        ))}
      </div>
      {panel.series.length > 1 && (
        <footer className={styles.legend}>
          {panel.series.map((series) => (
            <span key={series.label}>
              <i className={styles['legend' + series.tone[0].toUpperCase() + series.tone.slice(1)]} />
              {series.label}
            </span>
          ))}
        </footer>
      )}
    </section>
  );
}

export function DashboardSectionCharts({ role, section }: { role: Role; section: Section }) {
  const profile = getProfile(role, section);
  if (!profile) return null;

  return (
    <section className={styles.sectionCharts} aria-label={'Graphiques : ' + profile.title}>
      <header className={styles.sectionHeading}>
        <div>
          <p>{profile.eyebrow}</p>
          <h2>{profile.title}</h2>
          <span>{profile.description}</span>
        </div>
      </header>
      <div className={styles.panelGrid}>
        {profile.panels.map((panel, index) => (
          <BarPanel key={profile.title + panel.title} panel={panel} index={index} />
        ))}
      </div>
      <p className={styles.disclaimer}>Données synthétiques de démonstration · les tableaux restent la référence détaillée.</p>
    </section>
  );
}
