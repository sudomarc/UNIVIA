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

## Navigation interactive

Chaque entrée ouvre son contenu dans la zone centrale, sans rechargement :

- **Vue générale** : indicateurs de présence et registre filtrable.
- **Absences** : liste des absences et états de justification.
- **Gestion académique → Classes & cours** : vues « Classes » et « Cours » accessibles par onglets.
- **Gestion académique → Élèves & cartes QR** : vues « Élèves » et « Cartes QR » dans le même écran, accessibles par onglets.
- **Scolarité** : aperçu des grilles de frais scolaires.
- **Comptabilité** : écran de restriction ; aucun paiement, reçu ou mouvement financier détaillé n'est exposé à la Direction.
- **Menu Admin / Direction** dans la barre supérieure : panneau déroulant calqué sur celui des notifications, avec trois destinations — **Comptes**, **Paramètres** et **Abonnement**. Les choix ouvrent la section correspondante et ferment le menu.
- **Comptes** : identité, rôle, adresse de démonstration et établissement associé.
- **Paramètres** : langue, fuseau horaire, devise d'affichage et aperçu sécurité ; l'enregistrement des préférences reste local à cette maquette.
- **Abonnement** : aperçu du forfait, du cycle de facturation, des modules et des quotas. Aucun changement de forfait, paiement ou facture réelle n'est effectué.
- **Cloche Notifications** : panneau déroulant avec trois notifications synthétiques, lecture individuelle ou globale et accès au centre de notifications.

Le titre, le fil d'Ariane et l'état actif suivent la rubrique sélectionnée. La cloche s'ouvre et se ferme au clic, se ferme à l'extérieur ou avec Échap. La navigation et les onglets restent utilisables au clavier.

## Données et comportements

Toutes les données sont des fixtures synthétiques locales, sans API ni accès Supabase Production. Les montants de Scolarité et les quotas d'Abonnement sont illustratifs et ne constituent pas des tarifs ou limites contractuels.

- filtres locaux par date, classe et cours sur la vue générale ;
- bouton « Actualiser » qui indique explicitement qu'il actualise les données de démonstration ;
- export CSV local du registre filtré ;
- préférences de démonstration modifiables localement, sans sauvegarde serveur ;
- lecture des notifications locale à la maquette ;
- absences non calculées pour les cours en cours ou à venir ;
- aucune génération réelle de QR ni modification de dossier ;
- aucun paiement ou changement de forfait.

## Limites

Cette route est une maquette UX/UI, pas une livraison des workflows métier. Admissions n'est pas ajoutée. Scolarité, Comptabilité, Compte, Abonnement et Notifications présentent des aperçus isolés ; leurs opérations réelles continuent de relever des pages et API métier existantes, avec leurs contrôles d'accès. Les données opérationnelles réelles devront venir des API et permissions de UNIVIA.

Aucune route métier, permission, API, schéma, migration, Auth, RLS, Storage ou donnée Supabase Production n'est modifié.
