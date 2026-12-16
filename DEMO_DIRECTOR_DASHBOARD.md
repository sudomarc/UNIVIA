# Maquette du dashboard Directeur — UNIVIA

## Accès

Route isolée, réservée à l'évaluation UX/UI :

```
http://localhost:3000/demo/dashboard-directeur
```

## Référence visuelle

La page suit l'image utilisateur `VerifyCheck Attendance Dashboard and Mobile Scanner.png`, citée par la révision du 23 novembre 2026 de `docs/design-brief.md`.

- Sidebar claire de 220 px, logo UNIVIA, pictogrammes et entrée active bleu marine.
- « Classes & cours » et « Élèves & cartes QR » regroupés sous « Gestion académique ».
- Rubrique « Compte » avec « Mon compte », « Paramètres » et « Abonnement ».
- Pas de rubrique Notifications dans la sidebar ; cloche interactive dans la barre supérieure.
- Filtres Date / Classe / Cours et bouton « Actualiser ».
- Quatre indicateurs avec pictogrammes, valeurs, sous-textes et accents latéraux.
- Registre à six colonnes avec statuts textuels en pastilles.

## Profils et abonnements simulés

Le menu du compte contient un bouton compact **Changer de profil** qui déplie le sélecteur de rôles sans quitter la maquette. Il permet d'ouvrir immédiatement l'espace de démonstration de chacun des cinq rôles applicatifs cadrés, sans identifiant ni mot de passe :

- **Super Admin plateforme** : établissements, comptes plateforme, plans/abonnements et activité/audit. Vue SaaS agrégée ; aucun accès métier implicite aux dossiers des écoles.
- **Administrateur d'établissement** : pilotage, organisation académique, élèves/cartes QR, scolarité, absences, équipe et rapports.
- **Responsable scolarité** : dossiers élèves, organisation académique, inscriptions/scolarité, absences, examens/résultats et rapports.
- **Comptable / responsable financier** : frais, journal des règlements, validation comptable simulée et rapports financiers.
- **Agent de pointage** : écran de scan QR simulé et historique/absences.

Le sélecteur **Simuler un autre abonnement** se trouve dans l'écran Abonnement. Les forfaits de démonstration Essentiel, Professionnel et Établissement+ (noms et quotas fictifs, non validés commercialement) modifient les modules de navigation disponibles. Les permissions du rôle restent indépendantes des entitlements : le forfait n'accorde jamais à lui seul un droit utilisateur. Les profils et forfaits Enseignant, Étudiant, Candidat et Parent ne sont pas présentés comme des rôles déjà livrés ; ils restent des espaces futurs selon le cadrage produit.

## Navigation interactive

Chaque entrée ouvre son contenu dans la zone centrale, sans rechargement :

- **Vue générale** : indicateurs de présence et registre filtrable.
- **Absences** : liste des absences et états de justification.
- **Gestion académique → Classes & cours** : vues « Classes » et « Cours » accessibles par onglets.
- **Gestion académique → Élèves & cartes QR** : vues « Élèves » et « Cartes QR » dans le même écran, accessibles par onglets.
- **Scolarité** : aperçu des grilles de frais scolaires.
- **Comptabilité** : écran réservé au profil Comptable dans cette maquette ; le profil Direction ne voit pas les paiements individuels.
- **Menu Admin / Direction** dans la barre supérieure : panneau déroulant calqué sur celui des notifications, avec trois destinations — **Comptes**, **Paramètres** et **Abonnement**. Les choix ouvrent la section correspondante et ferment le menu.
- **Comptes** : identité, rôle, adresse de démonstration et établissement associé.
- **Paramètres** : langue, fuseau horaire, devise d'affichage et aperçu sécurité ; l'enregistrement des préférences reste local à cette maquette.
- **Abonnement** : aperçu du forfait, du cycle de facturation, des modules et des quotas. Aucun changement de forfait, paiement ou facture réelle n'est effectué.
- **Cloche Notifications** : panneau déroulant avec trois notifications synthétiques, lecture individuelle ou globale et accès au centre de notifications.

Le titre, le fil d'Ariane et l'état actif suivent la rubrique sélectionnée. La cloche s'ouvre et se ferme au clic, se ferme à l'extérieur ou avec Échap. La navigation et les onglets restent utilisables au clavier.

## Données et comportements

Toutes les données sont des fixtures synthétiques locales, sans API ni accès Supabase Production. Le changement de profil et de forfait est une simulation côté navigateur, sans authentification ni modification des permissions réelles. Les montants de Scolarité et les quotas d'Abonnement sont illustratifs et ne constituent pas des tarifs ou limites contractuels.

- filtres locaux par date, classe et cours sur la vue générale ;
- bouton « Actualiser » qui indique explicitement qu'il actualise les données de démonstration ;
- export CSV local du registre filtré ;
- préférences de démonstration modifiables localement, sans sauvegarde serveur ;
- lecture des notifications locale à la maquette ;
- absences non calculées pour les cours en cours ou à venir ;
- aucune génération réelle de QR ni modification de dossier ;
- aucun paiement ou changement de forfait.

## Limites

Cette route est une maquette UX/UI multi-profils, pas une livraison des workflows métier. Admissions n'est pas ajoutée. Scolarité, Comptabilité, Compte, Abonnement et Notifications présentent des aperçus isolés ; leurs opérations réelles continuent de relever des pages et API métier existantes, avec leurs contrôles d'accès. Les données opérationnelles réelles devront venir des API et permissions de UNIVIA.

Aucune route métier, permission, API, schéma, migration, Auth, RLS, Storage ou donnée Supabase Production n'est modifié.


## Analyse visuelle et animations de démonstration

La vue d'accueil de chaque profil inclut désormais un bloc d'analyse distinct :
- graphique SVG de tendance, avec sélecteur de période « 7 jours / 6 mois » ;
- répartition synthétique des données correspondant au rôle ;
- file de priorités avec marquage local « traité / à retraiter » ;
- historique d'activité du profil actif.

Les graphiques utilisent exclusivement des données synthétiques déclarées dans `DashboardInsights.tsx`. Elles ne proviennent pas d'une API et ne doivent pas être interprétées comme des métriques réelles de l'établissement. Les valeurs financières apparaissent uniquement dans le profil Comptabilité. La vue Direction reste centrée sur les présences et les effectifs ; elle n'expose pas de compte financier individuel.

Les animations sont limitées au tracé des courbes, à l'apparition des points et à la progression des barres. Elles respectent `prefers-reduced-motion`. Les actions « Marquer comme traité » ne modifient qu'un état React local, sans persistance ni écriture métier.


## Graphiques répartis et animations contextuelles

Les visualisations ne sont plus regroupées uniquement sur l’accueil. Elles apparaissent sur les rubriques où elles facilitent une comparaison ou une décision :

- **Direction** : tendance des présences, effectifs par classe, absences et rapports ; aucun montant individuel ou détail financier.
- **Scolarité** : état des dossiers, complétude, inscriptions, organisation des cours et évaluations ; pas de montant financier.
- **Comptabilité** : recettes/dépenses, encaissements par canal et état des règlements.
- **Pointage** : scans par période et file de synchronisation simulée.
- **Administration plateforme** : portefeuille par offre, états des établissements, comptes et activité d’audit.
- **Équipe / abonnement** : répartition des comptes et visualisation normalisée de la consommation des quotas.

Les graphiques de catégories utilisent des barres comparables ; les courbes de tendance restent sur les vues synthétiques. Les tableaux détaillés sont conservés. Les périodes, unités et légendes sont explicites. Le graphique principal permet de sélectionner un point à la souris ou au clavier (flèches, Début, Fin) ; la valeur exacte est annoncée via une zone de statut accessible.

### Mouvement appliqué

- Tracé progressif des courbes à l’ouverture et au changement de période.
- Apparition séquencée des points et mise en évidence du point sélectionné avec un repère vertical.
- Progression des barres avec décalage court entre les lignes.
- Transition brève des valeurs KPI lors d’un changement de filtre ou de profil.
- Transition de contexte sur le titre de page et ouverture du panneau de compte.
- Balayage de lecture dans le scanner uniquement après un clic sur « Simuler un scan QR ».
- Retour visuel bref quand une priorité est marquée comme traitée.

Tous ces mouvements respectent `prefers-reduced-motion`. Ils ne servent jamais seuls à transmettre un statut ; les libellés et valeurs restent visibles et lisibles. Les interactions sont annulables et n'écrivent aucune donnée métier.

### Références Apple appliquées

- Human Interface Guidelines — [Motion](https://developer.apple.com/design/human-interface-guidelines/motion) : mouvement intentionnel, bref, cohérent et désactivable.
- Human Interface Guidelines — [Charts](https://developer.apple.com/design/human-interface-guidelines/charts) : choix du type de marque, axes, légendes, résumés et interaction avec les points.
- Human Interface Guidelines — [Charting data](https://developer.apple.com/design/human-interface-guidelines/charting-data) : simplicité, niveau de détail progressif, continuité visuelle et utilité du graphique.
- Human Interface Guidelines — [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) et [VoiceOver](https://developer.apple.com/design/human-interface-guidelines/voiceover) : descriptions accessibles et réduction des mouvements.
- Developer Documentation — [SwiftUI Animations](https://developer.apple.com/documentation/swiftui/animations) : animations pilotées par les changements d’état et transitions ciblées. Les principes sont adaptés ici à React/CSS ; SwiftUI n’est pas utilisé dans cette interface web.

Ces documents guident l’ergonomie et l’accessibilité ; ils ne constituent pas une validation Apple du produit UNIVIA.


## Environnement administrable Demo 1

Pour une démonstration plus complète avec élèves, classes, cours, profils simulés et cartes QR imprimables, utiliser la route dédiée :

`/demo/etablissement-1` (alias court : `/demo`).

Cet espace est séparé de la maquette multi-profils ci-dessus. Toutes ses données sont synthétiques et persistées dans le stockage local du navigateur. Les profils `@demo1.univia.test` ne sont pas des comptes Auth et ne permettent pas de connexion. Les cartes QR encodent uniquement des identifiants fictifs. Aucun appel Supabase ni écriture Production n'est exécuté.

Voir `docs/DEMO1.md` pour les limites et le fonctionnement du reset local.
